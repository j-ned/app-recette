import type { UserId } from '../auth/auth-service.js';
import type { RecipeStore } from '../store.js';

export interface FavoriteStore {
  list(userId: UserId): Promise<readonly string[]>;
  /** `false` si la recette n'existe pas : rien n'est ajouté. */
  add(userId: UserId, recipeId: string): Promise<boolean>;
  remove(userId: UserId, recipeId: string): Promise<void>;
  merge(userId: UserId, recipeIds: readonly string[]): Promise<readonly string[]>;
}

/** Store de développement et de test ; la prod utilise le store Drizzle. */
export function createInMemoryFavoriteStore(recipes: RecipeStore): FavoriteStore {
  let byUser: ReadonlyMap<UserId, ReadonlySet<string>> = new Map();

  const idsOf = (userId: UserId): ReadonlySet<string> => byUser.get(userId) ?? new Set();

  const addAll = (userId: UserId, recipeIds: Iterable<string>): void => {
    byUser = new Map(byUser).set(userId, new Set([...idsOf(userId), ...recipeIds]));
  };

  return {
    list(userId) {
      return Promise.resolve([...idsOf(userId)]);
    },

    async add(userId, recipeId) {
      if (!(await recipes.getById(recipeId))) return false;
      addAll(userId, [recipeId]);
      return true;
    },

    remove(userId, recipeId) {
      byUser = new Map(byUser).set(
        userId,
        new Set([...idsOf(userId)].filter((id) => id !== recipeId)),
      );
      return Promise.resolve();
    },

    async merge(userId, recipeIds) {
      const known = new Set((await recipes.getAll()).map((recipe) => recipe.id));
      addAll(
        userId,
        recipeIds.filter((id) => known.has(id)),
      );
      return [...idsOf(userId)];
    },
  };
}
