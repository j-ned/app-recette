import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { INITIAL_RECIPES } from '../src/app/core/data/initial-recipes.js';
import { UserIdSchema } from './auth/auth-service.js';
import { createDrizzleFavoriteStore } from './db/drizzle-favorite-store.js';
import { createDrizzleStore, type AppDatabase } from './db/drizzle-store.js';
import * as schema from './db/schema.js';
import { seedRecipes } from './db/seed-data.js';
import { createInMemoryFavoriteStore, type FavoriteStore } from './favorites/favorite-store.js';
import { createInMemoryStore, type RecipeStore } from './store.js';
import { aCreateRecipeInput } from './testing/recipe-builder.js';

const ana = UserIdSchema.parse('user-ana');
const bob = UserIdSchema.parse('user-bob');

const [first, second, third] = INITIAL_RECIPES.map((recipe) => recipe.id);
assert(first && second && third, 'au moins trois recettes de démonstration');

const sorted = (ids: readonly string[]) => [...ids].sort((a, b) => a.localeCompare(b));

interface FavoriteHarness {
  readonly favorites: FavoriteStore;
  readonly recipes: RecipeStore;
  readonly dispose: () => Promise<void>;
}

interface PgliteFavoriteHarness extends FavoriteHarness {
  readonly db: AppDatabase;
}

async function pgliteHarness(): Promise<PgliteFavoriteHarness> {
  const client = new PGlite();
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: 'server/db/migrations' });
  await seedRecipes(db, INITIAL_RECIPES);
  await db.insert(schema.users).values([
    { id: ana, name: 'Ana', email: 'ana@famille.example' },
    { id: bob, name: 'Bob', email: 'bob@famille.example' },
  ]);
  return {
    db,
    favorites: createDrizzleFavoriteStore(db),
    recipes: createDrizzleStore(db),
    dispose: () => client.close(),
  };
}

function memoryHarness(): Promise<FavoriteHarness> {
  const recipes = createInMemoryStore();
  return Promise.resolve({
    favorites: createInMemoryFavoriteStore(recipes),
    recipes,
    dispose: () => Promise.resolve(),
  });
}

const harnesses: Record<string, () => Promise<FavoriteHarness>> = {
  mémoire: memoryHarness,
  'Postgres (Drizzle + migrations)': pgliteHarness,
};

describe.each(Object.entries(harnesses))('FavoriteStore — %s', (_name, makeHarness) => {
  let harness: FavoriteHarness;
  let favorites: FavoriteStore;

  beforeEach(async () => {
    harness = await makeHarness();
    favorites = harness.favorites;
  });

  afterEach(async () => {
    await harness.dispose();
  });

  it('ne liste aucun favori pour un compte neuf', async () => {
    expect(await favorites.list(ana)).toEqual([]);
  });

  it('ajoute un favori au seul compte qui l’ajoute', async () => {
    expect(await favorites.add(ana, first)).toBe(true);

    expect(await favorites.list(ana)).toEqual([first]);
    expect(await favorites.list(bob)).toEqual([]);
  });

  it('garde une seule entrée quand le même favori est ajouté deux fois', async () => {
    await favorites.add(ana, first);

    expect(await favorites.add(ana, first)).toBe(true);
    expect(await favorites.list(ana)).toEqual([first]);
  });

  it('refuse un favori sur une recette inconnue, sans rien ajouter', async () => {
    expect(await favorites.add(ana, 'recette-inconnue')).toBe(false);
    expect(await favorites.list(ana)).toEqual([]);
  });

  it('retire un favori sans toucher aux autres', async () => {
    await favorites.add(ana, first);
    await favorites.add(ana, second);

    await favorites.remove(ana, first);

    expect(await favorites.list(ana)).toEqual([second]);
  });

  it('accepte le retrait d’un favori absent, sans effet', async () => {
    await favorites.add(ana, first);

    await favorites.remove(ana, second);
    await favorites.remove(ana, 'recette-inconnue');

    expect(await favorites.list(ana)).toEqual([first]);
  });

  it('ne retire que le favori du compte qui le retire', async () => {
    await favorites.add(ana, first);
    await favorites.add(bob, first);

    await favorites.remove(ana, first);

    expect(await favorites.list(ana)).toEqual([]);
    expect(await favorites.list(bob)).toEqual([first]);
  });

  it('fusionne une liste et renvoie l’union avec les favoris existants', async () => {
    await favorites.add(ana, first);

    const merged = await favorites.merge(ana, [second, third]);

    expect(sorted(merged)).toEqual(sorted([first, second, third]));
    expect(sorted(await favorites.list(ana))).toEqual(sorted([first, second, third]));
  });

  it('dédoublonne une fusion qui répète des ids ou reprend un favori existant', async () => {
    await favorites.add(ana, first);

    const merged = await favorites.merge(ana, [first, second, second]);

    expect(sorted(merged)).toEqual(sorted([first, second]));
    expect(sorted(await favorites.list(ana))).toEqual(sorted([first, second]));
  });

  it('ignore les ids inconnus d’une fusion', async () => {
    const merged = await favorites.merge(ana, ['recette-inconnue', second]);

    expect(merged).toEqual([second]);
    expect(await favorites.list(ana)).toEqual([second]);
  });

  it('rend les favoris existants pour une fusion vide', async () => {
    await favorites.add(ana, first);

    expect(await favorites.merge(ana, [])).toEqual([first]);
  });

  it('ne fusionne que dans le compte visé', async () => {
    await favorites.add(bob, third);

    await favorites.merge(ana, [first]);

    expect(await favorites.list(bob)).toEqual([third]);
  });

  it('vide les favoris du seul compte visé, sans toucher aux recettes', async () => {
    await favorites.add(ana, first);
    await favorites.add(ana, second);
    await favorites.add(bob, first);

    await favorites.clear(ana);

    expect(await favorites.list(ana)).toEqual([]);
    expect(await favorites.list(bob)).toEqual([first]);
    expect(await harness.recipes.getAll()).toHaveLength(INITIAL_RECIPES.length);
  });

  it('termine sans erreur ni effet quand on vide deux fois, ou un compte sans favori', async () => {
    await favorites.add(bob, second);
    await favorites.add(ana, first);
    await favorites.clear(ana);

    await favorites.clear(ana);
    await favorites.clear(UserIdSchema.parse('user-sans-favori'));

    expect(await favorites.list(ana)).toEqual([]);
    expect(await favorites.list(bob)).toEqual([second]);
  });

  it('retire des favoris d’un autre compte les recettes supprimées avec leur auteur', async () => {
    const created = await harness.recipes.create(aCreateRecipeInput(), ana);
    await favorites.add(bob, created.id);
    await favorites.add(bob, first);

    await harness.recipes.deleteAllOwnedBy(ana);

    expect(await favorites.list(bob)).toEqual([first]);
  });
});

describe('FavoriteStore — Postgres : cycle de vie lié aux recettes et aux comptes', () => {
  let harness: PgliteFavoriteHarness;

  beforeEach(async () => {
    harness = await pgliteHarness();
  });

  afterEach(async () => {
    await harness.dispose();
  });

  it('fait disparaître le favori d’une recette supprimée', async () => {
    const { favorites, recipes } = harness;
    const created = await recipes.create(aCreateRecipeInput(), ana);
    await favorites.add(ana, created.id);
    await favorites.add(bob, created.id);
    await favorites.add(ana, first);

    await recipes.delete(created.id);

    expect(await favorites.list(ana)).toEqual([first]);
    expect(await favorites.list(bob)).toEqual([]);
  });

  it('fait disparaître les favoris d’un compte supprimé', async () => {
    const { db, favorites } = harness;
    await favorites.add(ana, first);
    await favorites.add(bob, first);

    await db.delete(schema.users).where(eq(schema.users.id, ana));

    expect(await favorites.list(ana)).toEqual([]);
    expect(await favorites.list(bob)).toEqual([first]);
  });
});
