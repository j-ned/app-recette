import { failureNotice } from '../../core/http/failure-message';
import { toAppError } from '../../core/http/http-problem';
import type { NoticeMessage } from '../../core/notifications/notice';

const success = (text: string): NoticeMessage => ({ kind: 'success', text });

export const MODERATION_NOTICES = {
  recipeHidden: success('Recette masquée.'),
  recipeRestored: success('Recette rétablie.'),
  recipeDeleted: success('Recette supprimée.'),
  commentHidden: success('Commentaire masqué.'),
  commentRestored: success('Commentaire rétabli.'),
  commentDeleted: success('Commentaire supprimé.'),
} as const satisfies Record<string, NoticeMessage>;

// Le message générique d'un 404 parle d'une recette : la modération vise aussi les commentaires.
export function moderationFailureNotice(cause: unknown): NoticeMessage {
  return toAppError(cause).kind === 'not-found'
    ? { kind: 'warning', text: 'Ce contenu n’existe plus.' }
    : failureNotice(cause);
}
