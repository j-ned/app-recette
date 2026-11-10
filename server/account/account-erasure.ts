import type { UserId } from '../auth/auth-service.js';
import type { FavoriteStore } from '../favorites/favorite-store.js';
import type { PhotoLibrary } from '../images/photo-library.js';
import type { RecipeStore } from '../store.js';

interface ErasurePorts {
  readonly recipes: RecipeStore;
  readonly favorites: FavoriteStore;
  readonly photos?: Pick<PhotoLibrary, 'eraseAllOf'> | undefined;
}

/**
 * Sans transaction : chaque étape est idempotente, une demande relancée termine l'effacement.
 * Les photos partent en premier : une panne de stockage laisse le compte entier.
 */
export function eraseAccountData({ recipes, favorites, photos }: ErasurePorts) {
  return async (userId: UserId): Promise<void> => {
    await photos?.eraseAllOf(userId);
    await favorites.clear(userId);
    await recipes.deleteAllOwnedBy(userId);
  };
}
