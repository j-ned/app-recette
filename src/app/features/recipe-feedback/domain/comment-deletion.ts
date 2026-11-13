import type { ConfirmationRequest } from '../../../core/dialogs/confirmation-request';
import type { RecipeComment } from '../../../core/models/recipe-comment.model';

/** Seul l'auteur peut modifier : `canEdit` distingue sa propre suppression d'une modération. */
export function commentDeletionRequest(
  comment: Pick<RecipeComment, 'canEdit' | 'authorName'>,
): ConfirmationRequest {
  return {
    title: comment.canEdit
      ? 'Supprimer votre commentaire ?'
      : `Supprimer le commentaire de ${comment.authorName} ?`,
    message: 'Cette action est définitive.',
    confirmLabel: 'Supprimer',
  };
}
