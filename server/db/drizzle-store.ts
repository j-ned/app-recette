import { and, count, desc, eq, isNotNull } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import type {
  CreateRecipeInput,
  UpdateRecipeInput,
} from '../../src/app/core/models/recipe.model.js';
import type { UserId } from '../auth/auth-service.js';
import { UNRESTRICTED_SCOPE } from '../moderation/read-scope.js';
import { type RecipeStore, type StoredRecipe, StoredRecipeSchema } from '../store.js';
import * as schema from './schema.js';
import { recipes, type NewRecipeRow, type RecipeRow } from './schema.js';
import { hiddenAtAfter, recipeVisibleTo } from './visibility.js';

/** Base Drizzle Postgres, quel que soit le driver (Neon HTTP en prod, PGlite en test). */
export type AppDatabase = PgDatabase<PgQueryResultHKT, typeof schema>;

/** La base est une frontière : chaque ligne est revalidée avant de sortir du store. */
function toStoredRecipe(row: RecipeRow): StoredRecipe {
  return StoredRecipeSchema.parse({
    ...row,
    bannerUrl: row.bannerUrl ?? undefined,
    caloriesPerServing: row.caloriesPerServing ?? undefined,
    createdAt: row.createdAt.toISOString(),
    hiddenAt: row.hiddenAt?.toISOString() ?? null,
  });
}

export function toRow(recipe: StoredRecipe): NewRecipeRow {
  return {
    ...recipe,
    bannerUrl: recipe.bannerUrl ?? null,
    caloriesPerServing: recipe.caloriesPerServing ?? null,
    createdAt: new Date(recipe.createdAt),
    hiddenAt: recipe.hiddenAt === null ? null : new Date(recipe.hiddenAt),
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
    async getAll(scope) {
      const rows = await db
        .select()
        .from(recipes)
        .where(recipeVisibleTo(scope))
        .orderBy(desc(recipes.createdAt));
      return rows.map(toStoredRecipe);
    },

    async getById(id, scope) {
      const [row] = await db
        .select()
        .from(recipes)
        .where(and(eq(recipes.id, id), recipeVisibleTo(scope)))
        .limit(1);
      return row ? toStoredRecipe(row) : null;
    },

    async setHidden(id, hidden) {
      const [row] = await db
        .update(recipes)
        .set({ hiddenAt: hiddenAtAfter(recipes.hiddenAt, hidden) })
        .where(eq(recipes.id, id))
        .returning();
      return row ? toStoredRecipe(row) : null;
    },

    async listHidden(limit) {
      const rows = await db
        .select()
        .from(recipes)
        .where(isNotNull(recipes.hiddenAt))
        .orderBy(desc(recipes.hiddenAt), desc(recipes.id))
        .limit(limit);
      return rows.map(toStoredRecipe);
    },

    async countHidden() {
      const [row] = await db
        .select({ hidden: count() })
        .from(recipes)
        .where(isNotNull(recipes.hiddenAt));
      return row?.hidden ?? 0;
    },

    async listOwnedBy(ownerId, limit) {
      const rows = await db
        .select()
        .from(recipes)
        .where(eq(recipes.ownerId, ownerId))
        .orderBy(desc(recipes.createdAt), desc(recipes.id))
        .limit(limit);
      return rows.map(toStoredRecipe);
    },

    async create(data: CreateRecipeInput, ownerId: UserId) {
      const recipe = StoredRecipeSchema.parse({
        ...data,
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        ownerId,
        hiddenAt: null,
      });
      const [row] = await db.insert(recipes).values(toRow(recipe)).returning();
      if (!row) throw new Error('Insertion de recette sans ligne retournée');
      return toStoredRecipe(row);
    },

    async update(id, patch) {
      const fields = definedFields(patch);
      if (Object.keys(fields).length === 0) return this.getById(id, UNRESTRICTED_SCOPE);
      const [row] = await db.update(recipes).set(fields).where(eq(recipes.id, id)).returning();
      return row ? toStoredRecipe(row) : null;
    },

    async delete(id) {
      const rows = await db.delete(recipes).where(eq(recipes.id, id)).returning({ id: recipes.id });
      return rows.length > 0;
    },

    async deleteAllOwnedBy(ownerId) {
      await db.delete(recipes).where(eq(recipes.ownerId, ownerId));
    },
  };
}
