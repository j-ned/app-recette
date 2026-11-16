import {
  type CreateRecipeInput,
  CreateRecipeSchema,
} from '../../src/app/core/models/recipe.model.js';
import type { StoredRecipe } from '../store.js';

type CopyDecision =
  | { readonly kind: 'copyable'; readonly content: CreateRecipeInput }
  | { readonly kind: 'not-public' }
  | { readonly kind: 'hidden' };

/**
 * Seule une recette publique non masquée se copie : copier une recette de groupe contournerait
 * « un seul groupe », copier une recette masquée blanchirait la modération.
 */
export function copyDecision(source: StoredRecipe): CopyDecision {
  if (source.audience.kind !== 'public') return { kind: 'not-public' };
  if (source.hiddenAt !== null) return { kind: 'hidden' };
  return { kind: 'copyable', content: CreateRecipeSchema.parse(source) };
}
