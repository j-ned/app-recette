import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { UserId } from '../auth/auth-service.js';
import type { FavoriteStore } from '../favorites/favorite-store.js';
import type { AppDatabase } from './drizzle-store.js';
import { favorites, recipes } from './schema.js';

export function createDrizzleFavoriteStore(db: AppDatabase): FavoriteStore {
  const ofUser = (userId: UserId) => eq(favorites.userId, userId);
  const favoriteOf = (userId: UserId, recipeId: string) =>
    and(ofUser(userId), eq(favorites.recipeId, recipeId));

  // L'existence de la recette est vérifiée par l'insertion elle-même : aucune course lecture/écriture.
  const insertExisting = (userId: UserId, recipeFilter: SQL) =>
    db
      .insert(favorites)
      .select(
        db
          .select({
            userId: sql<string>`${userId}`.as('user_id'),
            recipeId: recipes.id,
            createdAt: sql<Date>`now()`.as('created_at'),
          })
          .from(recipes)
          .where(recipeFilter),
      )
      .onConflictDoNothing();

  const list = async (userId: UserId): Promise<readonly string[]> => {
    const rows = await db
      .select({ recipeId: favorites.recipeId })
      .from(favorites)
      .where(ofUser(userId));
    return rows.map((row) => row.recipeId);
  };

  return {
    list,

    async add(userId, recipeId) {
      await insertExisting(userId, eq(recipes.id, recipeId));
      const [row] = await db
        .select({ recipeId: favorites.recipeId })
        .from(favorites)
        .where(favoriteOf(userId, recipeId))
        .limit(1);
      return row !== undefined;
    },

    async remove(userId, recipeId) {
      await db.delete(favorites).where(favoriteOf(userId, recipeId));
    },

    async merge(userId, recipeIds) {
      if (recipeIds.length > 0) await insertExisting(userId, inArray(recipes.id, [...recipeIds]));
      return list(userId);
    },

    async clear(userId) {
      await db.delete(favorites).where(ofUser(userId));
    },
  };
}
