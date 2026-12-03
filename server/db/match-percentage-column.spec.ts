import { readFile } from 'node:fs/promises';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import { sql } from 'drizzle-orm';
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes.js';
import { UserIdSchema } from '../auth/auth-service.js';
import { type GroupId, GroupIdSchema } from '../groups/group-store.js';
import type { Clock } from '../rate-limit.js';
import type { RecipeStore, StoredRecipe } from '../store.js';
import { createGroup, groupRecipesScene, type GroupRecipesScene } from '../testing/groups.js';
import { memberScope, unrestrictedScope } from '../testing/read-scopes.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { openSession } from '../testing/session.js';
import * as schema from './schema.js';

const clock: Clock = { now: () => Date.UTC(2026, 11, 2, 9, 0, 0) };
const HIDDEN_AT = new Date('2026-12-01T09:30:00.000Z');
const META = 'server/db/migrations/meta';

const [DEMO] = INITIAL_RECIPES;
assert(DEMO, 'recette de démonstration attendue');

const JournalSchema = z.looseObject({ entries: z.array(z.looseObject({ idx: z.number() })) });

interface World {
  readonly store: RecipeStore;
  readonly ana: ReturnType<typeof UserIdSchema.parse>;
  readonly martin: GroupId;
  readonly published: StoredRecipe;
  readonly hidden: StoredRecipe;
  readonly shared: StoredRecipe;
}

describe('Colonne match_percentage (Postgres)', () => {
  let scene: GroupRecipesScene;
  let world: World;

  const percentages = async () => {
    const rows = await scene.db
      .select({ id: schema.recipes.id, percentage: schema.recipes.matchPercentage })
      .from(schema.recipes);
    return new Map(rows.map((row) => [row.id, row.percentage]));
  };

  const dropColumn = () => scene.db.execute(sql`ALTER TABLE recipes DROP COLUMN match_percentage`);

  beforeEach(async () => {
    scene = await groupRecipesScene(clock);
    const session = await openSession(scene);
    const store = scene.recipes;
    const ana = UserIdSchema.parse(session.userId);
    const martin = GroupIdSchema.parse(await createGroup(session));
    const published = await store.create(aCreateRecipeInput({ title: 'Tarte d’Ana' }), ana);
    const soup = await store.create(aCreateRecipeInput({ title: 'Soupe d’Ana' }), ana);
    const hidden = await store.setHidden(soup.id, { at: HIDDEN_AT });
    const shared = await store.createInGroup(aCreateRecipeInput({ title: 'Gratin' }), ana, martin);
    assert(hidden && shared, 'recettes de la scène refusées');
    world = { store, ana, martin, published, hidden, shared };
  });

  afterEach(async () => {
    await scene.dispose();
  });

  it('reste un entier obligatoire qui vaut 98 par défaut', async () => {
    expect(
      await scene.db.execute(sql`
        SELECT data_type, is_nullable, column_default FROM information_schema.columns
        WHERE table_name = 'recipes' AND column_name = 'match_percentage'`),
    ).toMatchObject({
      rows: [{ data_type: 'integer', is_nullable: 'NO', column_default: '98' }],
    });
  });

  it('ne fait générer aucune migration : le schéma déclaré est celui du dernier instantané', async () => {
    const journal = JournalSchema.parse(
      JSON.parse(await readFile(`${META}/_journal.json`, 'utf8')),
    );
    const last = String(Math.max(...journal.entries.map(({ idx }) => idx))).padStart(4, '0');
    const deployed: unknown = JSON.parse(await readFile(`${META}/${last}_snapshot.json`, 'utf8'));

    expect(await generateMigration(deployed, generateDrizzleJson({ ...schema }))).toEqual([]);
  });

  it('reçoit 98 pour une recette créée, publique ou de groupe', async () => {
    const stored = await percentages();

    expect(stored.get(world.published.id)).toBe(98);
    expect(stored.get(world.shared.id)).toBe(98);
  });

  it('reçoit 98 pour chaque recette de démonstration semée', async () => {
    const stored = await percentages();

    expect(INITIAL_RECIPES.map(({ id }) => [id, stored.get(id)])).toEqual(
      INITIAL_RECIPES.map(({ id }) => [id, 98]),
    );
  });

  it.each<{ read: string; run: (world: World) => Promise<unknown> }>([
    { read: 'getAll', run: ({ store, ana }) => store.getAll(memberScope(ana)) },
    { read: 'getById', run: ({ store, shared }) => store.getById(shared.id, unrestrictedScope) },
    {
      read: 'pageInGroup',
      run: ({ store, ana, martin }) =>
        store.pageInGroup(martin, { after: null, limit: 10 }, memberScope(ana)),
    },
    {
      read: 'listVisibleAmong',
      run: ({ store, ana, published, shared }) =>
        store.listVisibleAmong([shared.id, DEMO.id, published.id], memberScope(ana)),
    },
    { read: 'listOwnedBy', run: ({ store, ana }) => store.listOwnedBy(ana, 10) },
    { read: 'listHidden', run: ({ store }) => store.listHidden(10) },
  ])('n’est pas lue par $read : même résultat une fois la colonne retirée', async ({ run }) => {
    const before = await run(world);
    await dropColumn();

    await expect(run(world)).resolves.toEqual(before);
  });

  it.each<{
    write: string;
    run: (world: World) => Promise<unknown>;
    expected: (world: World) => unknown;
  }>([
    {
      write: 'update',
      run: ({ store, published }) => store.update(published.id, { title: 'Tarte revue' }),
      expected: ({ published }) => ({ ...published, title: 'Tarte revue' }),
    },
    {
      write: 'setHidden',
      run: ({ store, hidden }) => store.setHidden(hidden.id, null),
      expected: ({ hidden }) => ({ ...hidden, hiddenAt: null }),
    },
    {
      write: 'publish',
      run: ({ store, ana, shared }) => store.publish(shared.id, ana),
      expected: ({ shared }) => ({ ...shared, audience: { kind: 'public' } }),
    },
  ])('n’est ni lue ni écrite par $write', async ({ run, expected }) => {
    await dropColumn();

    await expect(run(world)).resolves.toEqual(expected(world));
  });
});
