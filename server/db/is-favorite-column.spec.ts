import { sql } from 'drizzle-orm';
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes.js';
import { UserIdSchema } from '../auth/auth-service.js';
import { type GroupId, GroupIdSchema } from '../groups/group-store.js';
import type { Clock } from '../rate-limit.js';
import type { RecipeStore, StoredRecipe } from '../store.js';
import { createGroup, groupRecipesScene, type GroupRecipesScene } from '../testing/groups.js';
import { memberScope, unrestrictedScope } from '../testing/read-scopes.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { openSession } from '../testing/session.js';

const clock: Clock = { now: () => Date.UTC(2026, 11, 10, 9, 0, 0) };
const HIDDEN_AT = new Date('2026-12-09T09:30:00.000Z');

const [DEMO] = INITIAL_RECIPES;
assert(DEMO, 'recette de démonstration attendue');

interface World {
  readonly store: RecipeStore;
  readonly ana: ReturnType<typeof UserIdSchema.parse>;
  readonly martin: GroupId;
  readonly published: StoredRecipe;
  readonly hidden: StoredRecipe;
  readonly shared: StoredRecipe;
}

// ADR-0005 : les favoris vivent dans leur table ; la colonne ne doit plus être lue pour pouvoir
// être retirée. La création n'est pas couverte ici : tant que la colonne est déclarée au schéma,
// Drizzle la cite dans l'INSERT (valeur `default`). Son retrait du schéma va donc avec la migration.
describe('Colonne is_favorite (Postgres)', () => {
  let scene: GroupRecipesScene;
  let world: World;

  const dropColumn = () => scene.db.execute(sql`ALTER TABLE recipes DROP COLUMN is_favorite`);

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

  it.each<{ read: string; run: (world: World) => Promise<unknown> }>([
    { read: 'getAll', run: ({ store, ana }) => store.getAll(memberScope(ana)) },
    { read: 'getById', run: ({ store, shared }) => store.getById(shared.id, unrestrictedScope) },
    {
      read: 'page',
      run: ({ store, ana }) => store.page({ after: null, limit: 10 }, memberScope(ana)),
    },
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
