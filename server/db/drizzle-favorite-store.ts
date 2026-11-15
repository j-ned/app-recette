import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { UserId } from '../auth/auth-service.js';
import type { FavoriteStore } from '../favorites/favorite-store.js';
import type { ListScope, ReadScope } from '../moderation/read-scope.js';
import type { AppDatabase } from './drizzle-store.js';
import { favorites, recipes } from './schema.js';
import { recipeVisibleTo } from './visibility.js';

export function createDrizzleFavoriteStore(db: AppDatabase): FavoriteStore {
  const ofUser = (userId: UserId) => eq(favorites.userId, userId);
  const favoriteOf = (userId: UserId, recipeId: string) =>
    and(ofUser(userId), eq(favorites.recipeId, recipeId));

  // Existence et visibilité de la recette vérifiées par l'insertion elle-même : aucune course lecture/écriture.
  const insertVisible = (userId: UserId, recipeFilter: SQL, scope: ReadScope | ListScope) =>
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
          .where(and(recipeFilter, recipeVisibleTo(scope))),
      )
      .onConflictDoNothing();

  const selectVisible = (scope: ReadScope | ListScope, condition: SQL | undefined) =>
    db
      .select({ recipeId: favorites.recipeId })
      .from(favorites)
      .innerJoin(recipes, eq(recipes.id, favorites.recipeId))
      .where(and(condition, recipeVisibleTo(scope)));

  const list = async (userId: UserId, scope: ListScope): Promise<readonly string[]> => {
    const rows = await selectVisible(scope, ofUser(userId));
    return rows.map((row) => row.recipeId);
  };

  return {
    list,

    async add(userId, recipeId, scope) {
      await insertVisible(userId, eq(recipes.id, recipeId), scope);
      const [row] = await selectVisible(scope, favoriteOf(userId, recipeId)).limit(1);
      return row !== undefined;
    },

    async remove(userId, recipeId) {
      await db.delete(favorites).where(favoriteOf(userId, recipeId));
    },

    async merge(userId, recipeIds, scope) {
      if (recipeIds.length > 0) {
        await insertVisible(userId, inArray(recipes.id, [...recipeIds]), scope);
      }
      return list(userId, scope);
    },

    async clear(userId) {
      await db.delete(favorites).where(ofUser(userId));
    },
  };
}
