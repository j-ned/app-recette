import type { UserId } from '../auth/auth-service.js';
import type { FavoriteStore } from '../favorites/favorite-store.js';
import type { RecipeStore } from '../store.js';

interface ErasurePorts {
  readonly recipes: RecipeStore;
  readonly favorites: FavoriteStore;
}

/** Sans transaction : chaque étape est idempotente, une demande relancée termine l'effacement. */
export function eraseAccountData({ recipes, favorites }: ErasurePorts) {
  return async (userId: UserId): Promise<void> => {
    await favorites.clear(userId);
    await recipes.deleteAllOwnedBy(userId);
  };
}
