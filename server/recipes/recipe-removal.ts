import type { PhotoLibrary } from '../images/photo-library.js';
import type { RecipeStore, StoredRecipe } from '../store.js';

interface RecipeRemovalDeps {
  readonly store: RecipeStore;
  readonly photos?: PhotoLibrary | undefined;
}

/**
 * La photo est effacée au nom du propriétaire, jamais de l'acteur : `discard` ne supprime que ce
 * que le compte désigné possède, et une recette de démonstration n'a pas de photo hébergée.
 */
export async function removeRecipe(
  { store, photos }: RecipeRemovalDeps,
  recipe: StoredRecipe,
): Promise<boolean> {
  if (!(await store.delete(recipe.id))) return false;
  if (recipe.ownerId !== null) await photos?.discard(recipe.ownerId, 'recipe', recipe.imageUrl);
  return true;
}
