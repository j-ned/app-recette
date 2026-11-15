import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { INITIAL_RECIPES } from '../src/app/core/data/initial-recipes.js';
import { UserIdSchema } from './auth/auth-service.js';
import { createDrizzleFavoriteStore } from './db/drizzle-favorite-store.js';
import { createDrizzleStore, type AppDatabase } from './db/drizzle-store.js';
import * as schema from './db/schema.js';
import { seedRecipes } from './db/seed-data.js';
import { createInMemoryFavoriteStore, type FavoriteStore } from './favorites/favorite-store.js';
import { createInMemoryStore, type RecipeStore } from './store.js';
import { MATRIX_HIDDEN_AT, seedRecipeVisibilityMatrix } from './testing/moderation.js';
import { aCreateRecipeInput } from './testing/recipe-builder.js';
import { migratedPglite } from './testing/pglite.js';
import {
  memberScope,
  moderatorScope,
  publicScope,
  unrestrictedScope,
} from './testing/read-scopes.js';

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
  const client = await migratedPglite();
  const db = drizzle({ client, schema });
  await seedRecipes(db, INITIAL_RECIPES);
  await db.insert(schema.users).values([
    { id: ana, name: 'Ana', email: 'ana@famille.example' },
    { id: bob, name: 'Bob', email: 'bob@famille.example' },
  ]);
  return {
    db,
    favorites: createDrizzleFavoriteStore(db),
    recipes: createDrizzleStore(db, (work) => db.transaction(work)),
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
    expect(await favorites.list(ana, memberScope(ana))).toEqual([]);
  });

  it('ajoute un favori au seul compte qui l’ajoute', async () => {
    expect(await favorites.add(ana, first, unrestrictedScope)).toBe(true);

    expect(await favorites.list(ana, memberScope(ana))).toEqual([first]);
    expect(await favorites.list(bob, memberScope(bob))).toEqual([]);
  });

  it('garde une seule entrée quand le même favori est ajouté deux fois', async () => {
    await favorites.add(ana, first, unrestrictedScope);

    expect(await favorites.add(ana, first, unrestrictedScope)).toBe(true);
    expect(await favorites.list(ana, memberScope(ana))).toEqual([first]);
  });

  it('refuse un favori sur une recette inconnue, sans rien ajouter', async () => {
    expect(await favorites.add(ana, 'recette-inconnue', unrestrictedScope)).toBe(false);
    expect(await favorites.list(ana, memberScope(ana))).toEqual([]);
  });

  it('retire un favori sans toucher aux autres', async () => {
    await favorites.add(ana, first, unrestrictedScope);
    await favorites.add(ana, second, unrestrictedScope);

    await favorites.remove(ana, first);

    expect(await favorites.list(ana, memberScope(ana))).toEqual([second]);
  });

  it('accepte le retrait d’un favori absent, sans effet', async () => {
    await favorites.add(ana, first, unrestrictedScope);

    await favorites.remove(ana, second);
    await favorites.remove(ana, 'recette-inconnue');

    expect(await favorites.list(ana, memberScope(ana))).toEqual([first]);
  });

  it('ne retire que le favori du compte qui le retire', async () => {
    await favorites.add(ana, first, unrestrictedScope);
    await favorites.add(bob, first, unrestrictedScope);

    await favorites.remove(ana, first);

    expect(await favorites.list(ana, memberScope(ana))).toEqual([]);
    expect(await favorites.list(bob, memberScope(bob))).toEqual([first]);
  });

  it('fusionne une liste et renvoie l’union avec les favoris existants', async () => {
    await favorites.add(ana, first, unrestrictedScope);

    const merged = await favorites.merge(ana, [second, third], memberScope(ana));

    expect(sorted(merged)).toEqual(sorted([first, second, third]));
    expect(sorted(await favorites.list(ana, memberScope(ana)))).toEqual(
      sorted([first, second, third]),
    );
  });

  it('dédoublonne une fusion qui répète des ids ou reprend un favori existant', async () => {
    await favorites.add(ana, first, unrestrictedScope);

    const merged = await favorites.merge(ana, [first, second, second], memberScope(ana));

    expect(sorted(merged)).toEqual(sorted([first, second]));
    expect(sorted(await favorites.list(ana, memberScope(ana)))).toEqual(sorted([first, second]));
  });

  it('ignore les ids inconnus d’une fusion', async () => {
    const merged = await favorites.merge(ana, ['recette-inconnue', second], memberScope(ana));

    expect(merged).toEqual([second]);
    expect(await favorites.list(ana, memberScope(ana))).toEqual([second]);
  });

  it('rend les favoris existants pour une fusion vide', async () => {
    await favorites.add(ana, first, unrestrictedScope);

    expect(await favorites.merge(ana, [], memberScope(ana))).toEqual([first]);
  });

  it('ne fusionne que dans le compte visé', async () => {
    await favorites.add(bob, third, unrestrictedScope);

    await favorites.merge(ana, [first], memberScope(ana));

    expect(await favorites.list(bob, memberScope(bob))).toEqual([third]);
  });

  it('vide les favoris du seul compte visé, sans toucher aux recettes', async () => {
    await favorites.add(ana, first, unrestrictedScope);
    await favorites.add(ana, second, unrestrictedScope);
    await favorites.add(bob, first, unrestrictedScope);

    await favorites.clear(ana);

    expect(await favorites.list(ana, memberScope(ana))).toEqual([]);
    expect(await favorites.list(bob, memberScope(bob))).toEqual([first]);
    expect(await harness.recipes.getAll(publicScope)).toHaveLength(INITIAL_RECIPES.length);
  });

  it('termine sans erreur ni effet quand on vide deux fois, ou un compte sans favori', async () => {
    await favorites.add(bob, second, unrestrictedScope);
    await favorites.add(ana, first, unrestrictedScope);
    await favorites.clear(ana);

    await favorites.clear(ana);
    await favorites.clear(UserIdSchema.parse('user-sans-favori'));

    expect(await favorites.list(ana, memberScope(ana))).toEqual([]);
    expect(await favorites.list(bob, memberScope(bob))).toEqual([second]);
  });

  it('retire des favoris d’un autre compte les recettes supprimées avec leur auteur', async () => {
    const created = await harness.recipes.create(aCreateRecipeInput(), ana);
    await favorites.add(bob, created.id, unrestrictedScope);
    await favorites.add(bob, first, unrestrictedScope);

    await harness.recipes.deleteAllOwnedBy(ana);

    expect(await favorites.list(bob, memberScope(bob))).toEqual([first]);
  });

  describe('visibilité', () => {
    const seedFavoriteMatrix = async () => {
      const m = await seedRecipeVisibilityMatrix(harness.recipes, ana);
      for (const id of [m.anaHidden, m.demoHidden, m.anaVisible]) {
        await favorites.add(bob, id, unrestrictedScope);
      }
      for (const id of [m.anaHidden, m.demoHidden, m.demoVisible]) {
        await favorites.add(ana, id, unrestrictedScope);
      }
      return m;
    };

    it('n’inclut pas la recette masquée dans les favoris d’un lecteur qui ne la voit pas', async () => {
      const m = await seedFavoriteMatrix();

      expect(await favorites.list(bob, memberScope(bob))).toEqual([m.anaVisible]);
      expect(sorted(await favorites.list(ana, memberScope(ana)))).toEqual(
        sorted([m.anaHidden, m.demoVisible]),
      );
    });

    it('rend à l’administration toutes les recettes publiques en favori, masquées comprises', async () => {
      const m = await seedFavoriteMatrix();

      expect(sorted(await favorites.list(bob, moderatorScope(bob)))).toEqual(
        sorted([m.anaHidden, m.demoHidden, m.anaVisible]),
      );
    });

    it('refuse d’ajouter ou de fusionner une recette masquée invisible', async () => {
      const m = await seedRecipeVisibilityMatrix(harness.recipes, ana);

      const added = await favorites.add(bob, m.anaHidden, memberScope(bob));
      const merged = await favorites.merge(
        bob,
        [m.anaHidden, m.demoHidden, m.anaVisible],
        memberScope(bob),
      );

      expect(added).toBe(false);
      expect(merged).toEqual([m.anaVisible]);
      expect(await favorites.list(bob, memberScope(bob))).toEqual([m.anaVisible]);
    });

    it('laisse l’autrice mettre en favori sa recette masquée, pas la démonstration masquée', async () => {
      const m = await seedRecipeVisibilityMatrix(harness.recipes, ana);

      expect(await favorites.add(ana, m.anaHidden, memberScope(ana))).toBe(true);
      expect(await favorites.add(ana, m.demoHidden, memberScope(ana))).toBe(false);

      expect(await favorites.list(ana, memberScope(ana))).toEqual([m.anaHidden]);
    });

    it('garde le favori et le rend de nouveau après rétablissement', async () => {
      const created = await harness.recipes.create(aCreateRecipeInput(), ana);
      expect(await favorites.add(bob, created.id, memberScope(bob))).toBe(true);

      await harness.recipes.setHidden(created.id, { at: MATRIX_HIDDEN_AT });
      expect(await favorites.list(bob, memberScope(bob))).toEqual([]);
      await harness.recipes.setHidden(created.id, null);

      expect(await favorites.list(bob, memberScope(bob))).toEqual([created.id]);
    });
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
    await favorites.add(ana, created.id, unrestrictedScope);
    await favorites.add(bob, created.id, unrestrictedScope);
    await favorites.add(ana, first, unrestrictedScope);

    await recipes.delete(created.id);

    expect(await favorites.list(ana, memberScope(ana))).toEqual([first]);
    expect(await favorites.list(bob, memberScope(bob))).toEqual([]);
  });

  it('fait disparaître les favoris d’un compte supprimé', async () => {
    const { db, favorites } = harness;
    await favorites.add(ana, first, unrestrictedScope);
    await favorites.add(bob, first, unrestrictedScope);

    await db.delete(schema.users).where(eq(schema.users.id, ana));

    expect(await favorites.list(ana, memberScope(ana))).toEqual([]);
    expect(await favorites.list(bob, memberScope(bob))).toEqual([first]);
  });
});
