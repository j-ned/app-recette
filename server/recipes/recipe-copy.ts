import {
  type CreateRecipeInput,
  CreateRecipeSchema,
} from '../../src/app/core/models/recipe.model.js';
import type { Viewer } from '../auth/auth-service.js';
import type { StoredRecipe } from '../store.js';
import { isAuthor } from './authorization.js';

type CopyRefusal = 'forbidden' | 'not-public' | 'hidden';

type CopyDecision =
  | { readonly kind: 'not-found' }
  | { readonly kind: CopyRefusal }
  | { readonly kind: 'copyable'; readonly content: CreateRecipeInput };

const isDemo = (recipe: StoredRecipe): boolean => recipe.ownerId === null;

/**
 * Le droit passe avant l'état, pour ne rien révéler d'une recette d'autrui. Seule une recette
 * publique non masquée se copie : copier une recette de groupe contournerait « un seul groupe »,
 * copier une recette masquée blanchirait la modération.
 */
export function copyRefusal(recipe: StoredRecipe, viewer: Viewer): CopyRefusal | null {
  if (viewer.kind !== 'user' || !(isAuthor(recipe, viewer) || isDemo(recipe))) return 'forbidden';
  if (recipe.audience.kind !== 'public') return 'not-public';
  if (recipe.hiddenAt !== null) return 'hidden';
  return null;
}

export function copyDecision(found: StoredRecipe | null, viewer: Viewer): CopyDecision {
  if (!found) return { kind: 'not-found' };
  const refusal = copyRefusal(found, viewer);
  return refusal
    ? { kind: refusal }
    : { kind: 'copyable', content: CreateRecipeSchema.parse(found) };
}
