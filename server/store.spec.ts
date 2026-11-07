import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { type CreateRecipeInput, UpdateRecipeSchema } from '../src/app/core/models/recipe.model.js';
import { INITIAL_RECIPES } from '../src/app/core/data/initial-recipes.js';
import { UserIdSchema, type UserId } from './auth/auth-service.js';
import { createDrizzleStore } from './db/drizzle-store.js';
import * as schema from './db/schema.js';
import { seedRecipes } from './db/seed-data.js';
import { createInMemoryStore, type RecipeStore } from './store.js';
import { aCreateRecipeInput } from './testing/recipe-builder.js';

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

interface StoreHarness {
  readonly store: RecipeStore;
  readonly dispose: () => Promise<void>;
}

async function pgliteHarness(): Promise<StoreHarness> {
  const client = new PGlite();
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: 'server/db/migrations' });
  await seedRecipes(db, INITIAL_RECIPES);
  await db.insert(schema.users).values({ id: owner, name: 'Ana', email: 'ana@famille.example' });
  return { store: createDrizzleStore(db), dispose: () => client.close() };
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
    const list = await store.getAll();

    expect(list).toHaveLength(INITIAL_RECIPES.length);
  });

  it('récupère une recette par id, à l’identique', async () => {
    const expected = INITIAL_RECIPES[0];
    assert(expected);

    const recipe = await store.getById(expected.id);

    expect(recipe).toEqual({ ...expected, ownerId: null });
  });

  it('sert les recettes initiales sans auteur', async () => {
    const list = await store.getAll();

    expect(list.map((recipe) => recipe.ownerId)).toEqual(INITIAL_RECIPES.map(() => null));
  });

  it('conserve l’auteur d’une recette créée', async () => {
    const created = await store.create(aCreateRecipeInput(), owner);

    expect(created.ownerId).toBe(owner);
    expect((await store.getById(created.id))?.ownerId).toBe(owner);
    expect((await store.getAll()).find((recipe) => recipe.id === created.id)?.ownerId).toBe(owner);
  });

  it('renvoie null pour un id inconnu', async () => {
    expect(await store.getById('inconnu')).toBeNull();
  });

  it('crée une recette avec id, date et valeurs par défaut', async () => {
    const created = await store.create(pizza, owner);

    expect(created).toMatchObject({ ...pizza, matchPercentage: 98 });
    expect(await store.getById(created.id)).toEqual(created);
  });

  it('donne des ids distincts à deux créations simultanées', async () => {
    const [a, b] = await Promise.all([store.create(pizza, owner), store.create(pizza, owner)]);

    expect(a.id).not.toBe(b.id);
  });

  it('liste les recettes les plus récentes d’abord', async () => {
    const created = await store.create(pizza, owner);

    const [first] = await store.getAll();

    expect(first?.id).toBe(created.id);
  });

  it('applique une mise à jour partielle sans toucher au reste', async () => {
    const created = await store.create(pizza, owner);

    const updated = await store.update(created.id, { title: 'Pizza Marinara' });

    expect(updated).toEqual({ ...created, title: 'Pizza Marinara' });
    expect(await store.getById(created.id)).toEqual(updated);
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
    expect(await store.getById('id-pirate')).toBeNull();
  });

  it('renvoie null en mettant à jour une recette inconnue', async () => {
    expect(await store.update('inconnu', { title: 'X' })).toBeNull();
  });

  it('ne porte aucun favori sur les recettes lues : le favori appartient au compte', async () => {
    const created = await store.create(pizza, owner);

    const all = await store.getAll();
    const byId = await store.getById(created.id);

    expect(all.filter((recipe) => 'isFavorite' in recipe).map((recipe) => recipe.id)).toEqual([]);
    expect(byId).not.toHaveProperty('isFavorite');
  });

  it('supprime une recette existante et signale une suppression inconnue', async () => {
    const created = await store.create(pizza, owner);

    expect(await store.delete(created.id)).toBe(true);
    expect(await store.getById(created.id)).toBeNull();
    expect(await store.delete(created.id)).toBe(false);
  });
});
