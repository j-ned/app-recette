import { drizzle } from 'drizzle-orm/pglite';
import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';
import { type CreateRecipeInput, UpdateRecipeSchema } from '../src/app/core/models/recipe.model.js';
import { INITIAL_RECIPES } from '../src/app/core/data/initial-recipes.js';
import { UserIdSchema, type UserId } from './auth/auth-service.js';
import { createDrizzleStore } from './db/drizzle-store.js';
import * as schema from './db/schema.js';
import { seedRecipes } from './db/seed-data.js';
import type { ListScope, ReadScope } from './moderation/read-scope.js';
import { createInMemoryStore, type RecipeStore, type StoredRecipe } from './store.js';
import { aCreateRecipeInput } from './testing/recipe-builder.js';
import { migratedPglite } from './testing/pglite.js';
import {
  MATRIX_HIDDEN_AT,
  seedRecipeVisibilityMatrix,
  UNTOUCHED_DEMO_IDS,
  type RecipeVisibilityMatrix,
} from './testing/moderation.js';
import {
  memberScope,
  moderatorScope,
  publicScope,
  unrestrictedScope,
} from './testing/read-scopes.js';

const pizza = {
  title: 'Pizza Margherita Napolitaine',
  synopsis: 'Tomate San Marzano, Mozzarella di Bufala et basilic frais.',
  category: 'Tendances',
  imageUrl: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=800',
  prepTimeMinutes: 20,
  cookTimeMinutes: 5,
  servings: 2,
  difficulty: 'Moyen',
  tags: ['Italien', 'Pizza'],
  ingredients: [{ name: 'Farine Caputo', amount: '300g' }],
  steps: [{ order: 1, title: 'Empâtement', instruction: 'Pétrissez et laissez lever 24h.' }],
} satisfies CreateRecipeInput;

const owner: UserId = UserIdSchema.parse('user-ana');
const otherAuthor: UserId = UserIdSchema.parse('user-bob');
const administrator: UserId = UserIdSchema.parse('user-admin');

interface StoreHarness {
  readonly store: RecipeStore;
  readonly dispose: () => Promise<void>;
}

async function pgliteHarness(): Promise<StoreHarness> {
  const client = await migratedPglite();
  const db = drizzle({ client, schema });
  await seedRecipes(db, INITIAL_RECIPES);
  await db.insert(schema.users).values([
    { id: owner, name: 'Ana', email: 'ana@famille.example' },
    { id: otherAuthor, name: 'Bob', email: 'bob@famille.example' },
  ]);
  return {
    store: createDrizzleStore(db, (work) => db.transaction(work)),
    dispose: () => client.close(),
  };
}

const harnesses: Record<string, () => Promise<StoreHarness>> = {
  mémoire: () =>
    Promise.resolve({ store: createInMemoryStore(), dispose: () => Promise.resolve() }),
  'Postgres (Drizzle + migrations)': pgliteHarness,
};

describe.each(Object.entries(harnesses))('RecipeStore — %s', (_name, makeHarness) => {
  let harness: StoreHarness;
  let store: RecipeStore;

  beforeEach(async () => {
    harness = await makeHarness();
    store = harness.store;
  });

  afterEach(async () => {
    await harness.dispose();
  });

  it('retourne les recettes initiales', async () => {
    const list = await store.getAll(publicScope);

    expect(list).toHaveLength(INITIAL_RECIPES.length);
  });

  it('récupère une recette par id, à l’identique', async () => {
    const expected = INITIAL_RECIPES[0];
    assert(expected);

    const recipe = await store.getById(expected.id, unrestrictedScope);

    expect(recipe).toEqual({
      ...expected,
      ownerId: null,
      hiddenAt: null,
      audience: { kind: 'public' },
    });
  });

  it('sert les recettes initiales sans auteur', async () => {
    const list = await store.getAll(publicScope);

    expect(list.map((recipe) => recipe.ownerId)).toEqual(INITIAL_RECIPES.map(() => null));
  });

  it('conserve l’auteur d’une recette créée', async () => {
    const created = await store.create(aCreateRecipeInput(), owner);

    expect(created.ownerId).toBe(owner);
    expect((await store.getById(created.id, unrestrictedScope))?.ownerId).toBe(owner);
    expect(
      (await store.getAll(publicScope)).find((recipe) => recipe.id === created.id)?.ownerId,
    ).toBe(owner);
  });

  it('renvoie null pour un id inconnu', async () => {
    expect(await store.getById('inconnu', unrestrictedScope)).toBeNull();
  });

  it('crée une recette publique avec id, date et valeurs par défaut', async () => {
    const created = await store.create(pizza, owner);

    expect(created).toMatchObject({
      ...pizza,
      matchPercentage: 98,
      hiddenAt: null,
      audience: { kind: 'public' },
    });
    expect(await store.getById(created.id, unrestrictedScope)).toEqual(created);
  });

  it('donne des ids distincts à deux créations simultanées', async () => {
    const [a, b] = await Promise.all([store.create(pizza, owner), store.create(pizza, owner)]);

    expect(a.id).not.toBe(b.id);
  });

  it('liste les recettes les plus récentes d’abord', async () => {
    const created = await store.create(pizza, owner);

    const [first] = await store.getAll(publicScope);

    expect(first?.id).toBe(created.id);
  });

  it('applique une mise à jour partielle sans toucher au reste', async () => {
    const created = await store.create(pizza, owner);

    const updated = await store.update(created.id, { title: 'Pizza Marinara' });

    expect(updated).toEqual({ ...created, title: 'Pizza Marinara' });
    expect(await store.getById(created.id, unrestrictedScope)).toEqual(updated);
  });

  it('ignore une tentative de réécrire l’id ou la date de création', async () => {
    const created = await store.create(pizza, owner);
    const patch = UpdateRecipeSchema.parse({
      id: 'id-pirate',
      createdAt: '1970-01-01T00:00:00.000Z',
      title: 'Titre modifié',
    });

    const updated = await store.update(created.id, patch);

    expect(updated).toMatchObject({ id: created.id, createdAt: created.createdAt });
    expect(await store.getById('id-pirate', unrestrictedScope)).toBeNull();
  });

  it('renvoie null en mettant à jour une recette inconnue', async () => {
    expect(await store.update('inconnu', { title: 'X' })).toBeNull();
  });

  it('ne porte aucun favori sur les recettes lues : le favori appartient au compte', async () => {
    const created = await store.create(pizza, owner);

    const all = await store.getAll(publicScope);
    const byId = await store.getById(created.id, unrestrictedScope);

    expect(all.filter((recipe) => 'isFavorite' in recipe).map((recipe) => recipe.id)).toEqual([]);
    expect(byId).not.toHaveProperty('isFavorite');
  });

  it('supprime une recette existante et signale une suppression inconnue', async () => {
    const created = await store.create(pizza, owner);

    expect(await store.delete(created.id)).toBe(true);
    expect(await store.getById(created.id, unrestrictedScope)).toBeNull();
    expect(await store.delete(created.id)).toBe(false);
  });

  describe('deleteAllOwnedBy', () => {
    const demoIds = INITIAL_RECIPES.map((recipe) => recipe.id);
    const sortedIds = (recipes: readonly StoredRecipe[]) =>
      recipes.map((recipe) => recipe.id).sort((a, b) => a.localeCompare(b));

    it('supprime toutes les recettes de l’auteur, sans toucher à celles d’autrui ni aux démos', async () => {
      await store.create(aCreateRecipeInput({ title: 'Tarte aux pommes' }), owner);
      await store.create(aCreateRecipeInput({ title: 'Soupe au pistou' }), owner);
      const others = await store.create(
        aCreateRecipeInput({ title: 'Gratin de Bob' }),
        otherAuthor,
      );

      await store.deleteAllOwnedBy(owner);

      expect(await store.listOwnedBy(owner, 10)).toEqual([]);
      expect(await store.listOwnedBy(otherAuthor, 10)).toEqual([others]);
      expect(sortedIds(await store.getAll(publicScope))).toEqual(
        [...demoIds, others.id].sort((a, b) => a.localeCompare(b)),
      );
    });

    it('termine sans erreur ni effet quand on la relance', async () => {
      await store.create(aCreateRecipeInput({ title: 'Tarte aux pommes' }), owner);
      const others = await store.create(
        aCreateRecipeInput({ title: 'Gratin de Bob' }),
        otherAuthor,
      );
      await store.deleteAllOwnedBy(owner);

      await store.deleteAllOwnedBy(owner);

      expect(await store.listOwnedBy(owner, 10)).toEqual([]);
      expect(sortedIds(await store.getAll(publicScope))).toEqual(
        [...demoIds, others.id].sort((a, b) => a.localeCompare(b)),
      );
    });

    it('ne supprime rien pour un auteur qui n’a rien publié', async () => {
      const others = await store.create(
        aCreateRecipeInput({ title: 'Gratin de Bob' }),
        otherAuthor,
      );

      await store.deleteAllOwnedBy(owner);

      expect(sortedIds(await store.getAll(publicScope))).toEqual(
        [...demoIds, others.id].sort((a, b) => a.localeCompare(b)),
      );
    });
  });

  describe('listOwnedBy', () => {
    const createAt = async (
      iso: string,
      title: string,
      author: UserId = owner,
    ): Promise<StoredRecipe> => {
      vi.setSystemTime(new Date(iso));
      return store.create(aCreateRecipeInput({ title }), author);
    };

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('ne renvoie que les recettes de l’auteur, la plus récente d’abord', async () => {
      const first = await createAt('2026-11-01T08:00:00.000Z', 'Tarte aux pommes');
      await createAt('2026-11-02T08:00:00.000Z', 'Gratin de Bob', otherAuthor);
      const third = await createAt('2026-11-03T08:00:00.000Z', 'Soupe au pistou');
      const second = await createAt('2026-11-02T12:00:00.000Z', 'Pâtes au pesto');

      const owned = await store.listOwnedBy(owner, 10);

      expect(owned).toEqual([third, second, first]);
    });

    it('s’arrête à la borne demandée en gardant les plus récentes', async () => {
      await createAt('2026-11-01T08:00:00.000Z', 'Tarte aux pommes');
      const second = await createAt('2026-11-02T08:00:00.000Z', 'Pâtes au pesto');
      const third = await createAt('2026-11-03T08:00:00.000Z', 'Soupe au pistou');

      const owned = await store.listOwnedBy(owner, 2);

      expect(owned).toEqual([third, second]);
    });

    it('exclut les recettes de démonstration, sans auteur', async () => {
      const own = await createAt('2026-11-01T08:00:00.000Z', 'Tarte aux pommes');

      const owned = await store.listOwnedBy(owner, INITIAL_RECIPES.length + 10);

      expect(owned).toEqual([own]);
    });

    it('départage deux recettes publiées au même instant par id décroissant', async () => {
      const ids = [
        '00000000-0000-4000-8000-000000000001',
        '00000000-0000-4000-8000-000000000003',
        '00000000-0000-4000-8000-000000000002',
      ] as const;
      const nextId = vi.spyOn(crypto, 'randomUUID');
      for (const id of ids) nextId.mockReturnValueOnce(id);
      for (const title of ['Tarte aux pommes', 'Soupe au pistou', 'Pâtes au pesto']) {
        await createAt('2026-11-01T08:00:00.000Z', title);
      }
      nextId.mockRestore();

      const owned = await store.listOwnedBy(owner, 10);

      expect(owned.map((recipe) => recipe.id)).toEqual([
        '00000000-0000-4000-8000-000000000003',
        '00000000-0000-4000-8000-000000000002',
        '00000000-0000-4000-8000-000000000001',
      ]);
    });

    it('renvoie une liste vide à un auteur qui n’a rien publié', async () => {
      await createAt('2026-11-01T08:00:00.000Z', 'Gratin de Bob', otherAuthor);

      expect(await store.listOwnedBy(owner, 10)).toEqual([]);
    });
  });

  describe('visibilité et masquage', () => {
    const FIRST_HIDING = new Date('2026-11-12T09:30:00.000Z');
    const SECOND_HIDING = new Date('2026-11-12T18:45:00.000Z');
    const sorted = (ids: readonly string[]) => [...ids].sort((a, b) => a.localeCompare(b));
    const idsOf = async (scope: ListScope) =>
      sorted((await store.getAll(scope)).map((recipe) => recipe.id));
    const foundById = async (scope: ReadScope, m: RecipeVisibilityMatrix) => ({
      demoVisible: (await store.getById(m.demoVisible, scope)) !== null,
      demoHidden: (await store.getById(m.demoHidden, scope)) !== null,
      anaVisible: (await store.getById(m.anaVisible, scope)) !== null,
      anaHidden: (await store.getById(m.anaHidden, scope)) !== null,
    });

    it('ne rend au visiteur que les recettes non masquées, dans le catalogue et par identifiant', async () => {
      const m = await seedRecipeVisibilityMatrix(store, owner);

      expect(await idsOf(publicScope)).toEqual(
        sorted([...UNTOUCHED_DEMO_IDS, m.demoVisible, m.anaVisible]),
      );
      expect(await foundById(publicScope, m)).toEqual({
        demoVisible: true,
        demoHidden: false,
        anaVisible: true,
        anaHidden: false,
      });
    });

    it('ne rend à un autre membre que les recettes non masquées', async () => {
      const m = await seedRecipeVisibilityMatrix(store, owner);

      expect(await idsOf(memberScope(otherAuthor))).toEqual(
        sorted([...UNTOUCHED_DEMO_IDS, m.demoVisible, m.anaVisible]),
      );
      expect(await foundById(memberScope(otherAuthor), m)).toEqual({
        demoVisible: true,
        demoHidden: false,
        anaVisible: true,
        anaHidden: false,
      });
    });

    it('rend à l’autrice sa recette masquée, pas celle d’un autre ni la démonstration masquée', async () => {
      const m = await seedRecipeVisibilityMatrix(store, owner);

      expect(await idsOf(memberScope(owner))).toEqual(
        sorted([...UNTOUCHED_DEMO_IDS, m.demoVisible, m.anaVisible, m.anaHidden]),
      );
      expect(await foundById(memberScope(owner), m)).toEqual({
        demoVisible: true,
        demoHidden: false,
        anaVisible: true,
        anaHidden: true,
      });
      expect((await store.getById(m.anaHidden, memberScope(owner)))?.hiddenAt).toBe(
        MATRIX_HIDDEN_AT.toISOString(),
      );
    });

    it('liste à l’administration toutes les recettes publiques, masquées comprises, et les rend toutes par identifiant', async () => {
      const m = await seedRecipeVisibilityMatrix(store, owner);

      expect(await idsOf(moderatorScope(administrator))).toEqual(
        sorted([...UNTOUCHED_DEMO_IDS, m.demoVisible, m.demoHidden, m.anaVisible, m.anaHidden]),
      );
      expect(await foundById(unrestrictedScope, m)).toEqual({
        demoVisible: true,
        demoHidden: true,
        anaVisible: true,
        anaHidden: true,
      });
      expect((await store.getById(m.demoHidden, unrestrictedScope))?.hiddenAt).toBe(
        MATRIX_HIDDEN_AT.toISOString(),
      );
    });

    it('masque une recette avec la date fournie, et garde la première date si on la masque à nouveau', async () => {
      const created = await store.create(pizza, owner);

      const hidden = await store.setHidden(created.id, { at: FIRST_HIDING });
      const hiddenAgain = await store.setHidden(created.id, { at: SECOND_HIDING });

      expect(hidden).toEqual({ ...created, hiddenAt: FIRST_HIDING.toISOString() });
      expect(hiddenAgain).toEqual(hidden);
      expect(await store.getById(created.id, unrestrictedScope)).toEqual(hidden);
      expect(await store.getById(created.id, publicScope)).toBeNull();
    });

    it('rétablit une recette masquée, et rétablit sans effet une recette visible', async () => {
      const hiddenOne = await store.create(pizza, owner);
      const visibleOne = await store.create(aCreateRecipeInput({ title: 'Tarte' }), owner);
      await store.setHidden(hiddenOne.id, { at: FIRST_HIDING });

      const restored = await store.setHidden(hiddenOne.id, null);
      const untouched = await store.setHidden(visibleOne.id, null);

      expect(restored).toEqual({ ...hiddenOne, hiddenAt: null });
      expect(await store.getById(hiddenOne.id, publicScope)).toEqual(restored);
      expect(untouched).toEqual(visibleOne);
      expect(await store.getById(visibleOne.id, publicScope)).toEqual(visibleOne);
    });

    it('répond null en masquant ou rétablissant une recette inconnue', async () => {
      expect(await store.setHidden('inconnu', { at: FIRST_HIDING })).toBeNull();
      expect(await store.setHidden('inconnu', null)).toBeNull();
      expect(await store.getById('inconnu', unrestrictedScope)).toBeNull();
    });

    it('ne touche pas la date de masquage par une mise à jour du contenu', async () => {
      const created = await store.create(pizza, owner);
      await store.setHidden(created.id, { at: FIRST_HIDING });

      const updated = await store.update(created.id, { title: 'Pizza Marinara' });

      expect(updated).toEqual({
        ...created,
        title: 'Pizza Marinara',
        hiddenAt: FIRST_HIDING.toISOString(),
      });
      expect(await store.getById(created.id, unrestrictedScope)).toEqual(updated);
    });

    it('rend les recettes masquées dans « Mes recettes » de leur autrice', async () => {
      const m = await seedRecipeVisibilityMatrix(store, owner);

      const owned = await store.listOwnedBy(owner, 10);

      expect(owned.map(({ id, hiddenAt }) => ({ id, hiddenAt }))).toEqual(
        expect.arrayContaining([
          { id: m.anaVisible, hiddenAt: null },
          { id: m.anaHidden, hiddenAt: MATRIX_HIDDEN_AT.toISOString() },
        ]),
      );
      expect(owned).toHaveLength(2);
    });
  });

  describe('contenus masqués', () => {
    const at = (hour: number) => new Date(Date.UTC(2026, 10, 12, hour, 0, 0));
    const listed = async (limit: number) =>
      (await store.listHidden(limit)).map(({ id, hiddenAt }) => ({ id, hiddenAt }));

    it('liste les recettes masquées de la plus récente à la plus ancienne, bornées par la limite', async () => {
      await store.setHidden('recette-3', { at: at(9) });
      await store.setHidden('recette-7', { at: at(11) });
      await store.setHidden('recette-5', { at: at(10) });

      expect(await listed(10)).toEqual([
        { id: 'recette-7', hiddenAt: at(11).toISOString() },
        { id: 'recette-5', hiddenAt: at(10).toISOString() },
        { id: 'recette-3', hiddenAt: at(9).toISOString() },
      ]);
      expect(await listed(2)).toEqual([
        { id: 'recette-7', hiddenAt: at(11).toISOString() },
        { id: 'recette-5', hiddenAt: at(10).toISOString() },
      ]);
    });

    it('départage par identifiant décroissant les recettes masquées au même instant', async () => {
      for (const id of ['recette-3', 'recette-7', 'recette-5']) {
        await store.setHidden(id, { at: at(9) });
      }

      expect((await store.listHidden(10)).map((recipe) => recipe.id)).toEqual([
        'recette-7',
        'recette-5',
        'recette-3',
      ]);
    });

    it('rend entières les recettes masquées de tous les auteurs, démonstrations comprises', async () => {
      const created = await store.create(pizza, owner);
      const demo = await store.setHidden('recette-4', { at: at(9) });
      const own = await store.setHidden(created.id, { at: at(10) });

      expect(await store.listHidden(10)).toEqual([own, demo]);
    });

    it('compte les recettes masquées', async () => {
      expect(await store.countHidden()).toBe(0);

      await store.setHidden('recette-3', { at: at(9) });
      await store.setHidden('recette-7', { at: at(10) });

      expect(await store.countHidden()).toBe(2);
    });

    it('n’y fait plus figurer une recette rétablie', async () => {
      await store.setHidden('recette-3', { at: at(9) });
      await store.setHidden('recette-7', { at: at(10) });

      await store.setHidden('recette-7', null);

      expect(await listed(10)).toEqual([{ id: 'recette-3', hiddenAt: at(9).toISOString() }]);
      expect(await store.countHidden()).toBe(1);
    });
  });
});
