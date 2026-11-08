import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes.js';
import { UserIdSchema } from '../auth/auth-service.js';
import { createDrizzleFavoriteStore } from '../db/drizzle-favorite-store.js';
import { createDrizzleStore } from '../db/drizzle-store.js';
import * as schema from '../db/schema.js';
import { seedRecipes } from '../db/seed-data.js';
import { createInMemoryFavoriteStore, type FavoriteStore } from '../favorites/favorite-store.js';
import { createInMemoryStore, type RecipeStore } from '../store.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { eraseAccountData } from './account-erasure.js';

const ana = UserIdSchema.parse('user-ana');
const bob = UserIdSchema.parse('user-bob');

const [demo] = INITIAL_RECIPES.map((recipe) => recipe.id);
assert(demo, 'au moins une recette de démonstration');

const sorted = (ids: readonly string[]) => [...ids].sort((a, b) => a.localeCompare(b));

interface ErasureHarness {
  readonly recipes: RecipeStore;
  readonly favorites: FavoriteStore;
  readonly dispose: () => Promise<void>;
}

async function pgliteHarness(): Promise<ErasureHarness> {
  const client = new PGlite();
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: 'server/db/migrations' });
  await seedRecipes(db, INITIAL_RECIPES);
  await db.insert(schema.users).values([
    { id: ana, name: 'Ana', email: 'ana@famille.example' },
    { id: bob, name: 'Bob', email: 'bob@famille.example' },
  ]);
  return {
    recipes: createDrizzleStore(db),
    favorites: createDrizzleFavoriteStore(db),
    dispose: () => client.close(),
  };
}

function memoryHarness(): Promise<ErasureHarness> {
  const recipes = createInMemoryStore();
  return Promise.resolve({
    recipes,
    favorites: createInMemoryFavoriteStore(recipes),
    dispose: () => Promise.resolve(),
  });
}

const harnesses: Record<string, () => Promise<ErasureHarness>> = {
  mémoire: memoryHarness,
  'Postgres (Drizzle + migrations)': pgliteHarness,
};

describe.each(Object.entries(harnesses))('eraseAccountData — %s', (_name, makeHarness) => {
  let harness: ErasureHarness;

  beforeEach(async () => {
    harness = await makeHarness();
  });

  afterEach(async () => {
    await harness.dispose();
  });

  const seedTwoAccounts = async () => {
    const { recipes, favorites } = harness;
    const anaRecipe = await recipes.create(aCreateRecipeInput({ title: 'Tarte aux pommes' }), ana);
    const bobRecipe = await recipes.create(aCreateRecipeInput({ title: 'Gratin de Bob' }), bob);
    await favorites.add(ana, demo);
    await favorites.add(ana, bobRecipe.id);
    await favorites.add(bob, anaRecipe.id);
    await favorites.add(bob, demo);
    return { anaRecipe, bobRecipe };
  };

  it('efface les recettes et les favoris du compte, sans toucher à ceux d’un autre ni aux démos', async () => {
    const { bobRecipe } = await seedTwoAccounts();

    await eraseAccountData(harness)(ana);

    expect(await harness.recipes.listOwnedBy(ana, 10)).toEqual([]);
    expect(await harness.favorites.list(ana)).toEqual([]);
    expect(await harness.recipes.listOwnedBy(bob, 10)).toEqual([bobRecipe]);
    expect(await harness.favorites.list(bob)).toEqual([demo]);
    expect(sorted((await harness.recipes.getAll()).map((recipe) => recipe.id))).toEqual(
      sorted([...INITIAL_RECIPES.map((recipe) => recipe.id), bobRecipe.id]),
    );
  });

  it('se relance sans erreur après un effacement complet', async () => {
    await seedTwoAccounts();
    const erase = eraseAccountData(harness);
    await erase(ana);

    await erase(ana);

    expect(await harness.recipes.listOwnedBy(ana, 10)).toEqual([]);
    expect(await harness.favorites.list(ana)).toEqual([]);
    expect(await harness.favorites.list(bob)).toEqual([demo]);
  });

  it('termine un effacement interrompu après la suppression des recettes', async () => {
    await seedTwoAccounts();
    await harness.recipes.deleteAllOwnedBy(ana);

    await eraseAccountData(harness)(ana);

    expect(await harness.favorites.list(ana)).toEqual([]);
    expect(await harness.recipes.listOwnedBy(ana, 10)).toEqual([]);
  });
});
