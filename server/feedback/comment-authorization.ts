import type { UserId, Viewer } from '../auth/auth-service.js';
import type { StoredComment } from './comment-store.js';

type CommentDecision =
  { readonly kind: 'allowed' } | { readonly kind: 'forbidden' } | { readonly kind: 'not-found' };

/**
 * L'existence passe avant le droit. Seul l'auteur modifie ; l'auteur ou le propriétaire de la
 * recette suppriment — une recette de démonstration (`recipeOwnerId === null`) n'a pas de propriétaire.
 */
export function decideCommentAction(
  comment: StoredComment | null,
  recipeOwnerId: UserId | null,
  viewer: Extract<Viewer, { kind: 'user' }>,
  action: 'edit' | 'delete',
): CommentDecision {
  if (!comment) return { kind: 'not-found' };
  const isAuthor = comment.authorId === viewer.id;
  const ownsRecipe = recipeOwnerId !== null && recipeOwnerId === viewer.id;
  const allowed = action === 'edit' ? isAuthor : isAuthor || ownsRecipe;
  return allowed ? { kind: 'allowed' } : { kind: 'forbidden' };
}
