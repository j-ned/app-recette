import {
  type RecipeComment,
  RecipeCommentSchema,
} from '../../src/app/core/models/recipe-comment.model.js';
import type { UserId, Viewer } from '../auth/auth-service.js';
import type { StoredComment } from './comment-store.js';

/** Vue publique : le nom affiché de l'auteur, jamais son identifiant ni son e-mail. */
export function toCommentView(
  comment: StoredComment,
  viewer: Viewer,
  recipeOwnerId: UserId | null,
): RecipeComment {
  const isAuthor = viewer.kind === 'user' && viewer.id === comment.authorId;
  const ownsRecipe = viewer.kind === 'user' && viewer.id === recipeOwnerId;
  return RecipeCommentSchema.parse({
    ...comment,
    editedAt: comment.updatedAt,
    canEdit: isAuthor,
    canDelete: isAuthor || ownsRecipe,
  });
}
