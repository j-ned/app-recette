import type { StoredRecipe } from '../store.js';

type ModeratorEditDecision =
  | { readonly kind: 'not-found' }
  | { readonly kind: 'owned' }
  | { readonly kind: 'allowed'; readonly recipe: StoredRecipe };

/** L'admin ne réécrit que les recettes de démonstration : celle d'un membre reste à son auteur. */
export function decideModeratorEdit(recipe: StoredRecipe | null): ModeratorEditDecision {
  if (!recipe) return { kind: 'not-found' };
  return recipe.ownerId === null ? { kind: 'allowed', recipe } : { kind: 'owned' };
}
