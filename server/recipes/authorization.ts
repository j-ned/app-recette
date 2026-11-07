import type { Viewer } from '../auth/auth-service.js';
import type { StoredRecipe } from '../store.js';

type WriteDecision =
  | { readonly kind: 'allowed'; readonly recipe: StoredRecipe }
  | { readonly kind: 'forbidden' }
  | { readonly kind: 'not-found' };

/** Une recette sans auteur est une recette de démonstration : personne n'en est l'auteur. */
export function isAuthor(recipe: StoredRecipe, viewer: Viewer): boolean {
  return viewer.kind === 'user' && recipe.ownerId === viewer.id;
}

export function decideWrite(recipe: StoredRecipe | null, viewer: Viewer): WriteDecision {
  if (!recipe) return { kind: 'not-found' };
  return isAuthor(recipe, viewer) ? { kind: 'allowed', recipe } : { kind: 'forbidden' };
}
