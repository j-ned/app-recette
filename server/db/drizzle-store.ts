import { desc, eq, not } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import {
  type CreateRecipeInput,
  type Recipe,
  RecipeSchema,
  type UpdateRecipeInput,
} from '../../src/app/core/models/recipe.model';
import type { RecipeStore } from '../store';
import * as schema from './schema';
import { recipes, type NewRecipeRow, type RecipeRow } from './schema';

/** Base Drizzle Postgres, quel que soit le driver (Neon HTTP en prod, PGlite en test). */
export type AppDatabase = PgDatabase<PgQueryResultHKT, typeof schema>;

/** La base est une frontière : chaque ligne est revalidée avant de sortir du store. */
function toRecipe(row: RecipeRow): Recipe {
  return RecipeSchema.parse({
    ...row,
    bannerUrl: row.bannerUrl ?? undefined,
    caloriesPerServing: row.caloriesPerServing ?? undefined,
    createdAt: row.createdAt.toISOString(),
  });
}

export function toRow(recipe: Recipe): NewRecipeRow {
  return {
    ...recipe,
    bannerUrl: recipe.bannerUrl ?? null,
    caloriesPerServing: recipe.caloriesPerServing ?? null,
    createdAt: new Date(recipe.createdAt),
  };
}

function definedFields(patch: UpdateRecipeInput): Partial<NewRecipeRow> {
  const fields: Partial<NewRecipeRow> = {};
  for (const [key, value] of Object.entries(patch)) {
    if (value !== undefined) Object.assign(fields, { [key]: value });
  }
  return fields;
}

export function createDrizzleStore(db: AppDatabase): RecipeStore {
  return {
    async getAll() {
      const rows = await db.select().from(recipes).orderBy(desc(recipes.createdAt));
      return rows.map(toRecipe);
    },

    async getById(id) {
      const [row] = await db.select().from(recipes).where(eq(recipes.id, id)).limit(1);
      return row ? toRecipe(row) : null;
    },

    async create(data: CreateRecipeInput) {
      const recipe = RecipeSchema.parse({
        ...data,
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
      });
      const [row] = await db.insert(recipes).values(toRow(recipe)).returning();
      if (!row) throw new Error('Insertion de recette sans ligne retournée');
      return toRecipe(row);
    },

    async update(id, patch) {
      const fields = definedFields(patch);
      if (Object.keys(fields).length === 0) return this.getById(id);
      const [row] = await db.update(recipes).set(fields).where(eq(recipes.id, id)).returning();
      return row ? toRecipe(row) : null;
    },

    async delete(id) {
      const rows = await db.delete(recipes).where(eq(recipes.id, id)).returning({ id: recipes.id });
      return rows.length > 0;
    },

    async toggleFavorite(id) {
      // Bascule atomique côté SQL : deux clics concurrents ne s'annulent pas en lecture/écriture.
      const [row] = await db
        .update(recipes)
        .set({ isFavorite: not(recipes.isFavorite) })
        .where(eq(recipes.id, id))
        .returning();
      return row ? toRecipe(row) : null;
    },
  };
}
