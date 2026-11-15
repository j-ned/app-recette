import type { UserId } from '../auth/auth-service.js';
import type { ListScope, ReadScope } from '../moderation/read-scope.js';
import type { RecipeStore } from '../store.js';

export interface FavoriteStore {
  /** Les favoris sur une recette invisible dans `scope` sont conservés, mais pas rendus. */
  list(userId: UserId, scope: ListScope): Promise<readonly string[]>;
  /** `false` si la recette n'existe pas ou n'est pas visible dans `scope` : rien n'est ajouté. */
  add(userId: UserId, recipeId: string, scope: ReadScope): Promise<boolean>;
  remove(userId: UserId, recipeId: string): Promise<void>;
  merge(userId: UserId, recipeIds: readonly string[], scope: ListScope): Promise<readonly string[]>;
  clear(userId: UserId): Promise<void>;
}

/** Store de développement et de test ; la prod utilise le store Drizzle. */
export function createInMemoryFavoriteStore(recipes: RecipeStore): FavoriteStore {
  let byUser: ReadonlyMap<UserId, ReadonlySet<string>> = new Map();

  const idsOf = (userId: UserId): ReadonlySet<string> => byUser.get(userId) ?? new Set();

  const visibleIdsIn = async (scope: ListScope): Promise<ReadonlySet<string>> =>
    new Set((await recipes.getAll(scope)).map((recipe) => recipe.id));

  // Pas de clé étrangère en mémoire : une recette supprimée doit disparaître des favoris de tous.
  const list = async (userId: UserId, scope: ListScope): Promise<readonly string[]> => {
    const visible = await visibleIdsIn(scope);
    return [...idsOf(userId)].filter((id) => visible.has(id));
  };

  const addAll = (userId: UserId, recipeIds: Iterable<string>): void => {
    byUser = new Map(byUser).set(userId, new Set([...idsOf(userId), ...recipeIds]));
  };

  return {
    list,

    async add(userId, recipeId, scope) {
      if (!(await recipes.getById(recipeId, scope))) return false;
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

    async merge(userId, recipeIds, scope) {
      const visible = await visibleIdsIn(scope);
      addAll(
        userId,
        recipeIds.filter((id) => visible.has(id)),
      );
      return list(userId, scope);
    },

    clear(userId) {
      byUser = new Map([...byUser].filter(([owner]) => owner !== userId));
      return Promise.resolve();
    },
  };
}
