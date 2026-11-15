import { failureNotice } from '../../core/http/failure-message';
import { toAppError } from '../../core/http/http-problem';
import type { Recipe } from '../../core/models/recipe.model';
import type { NoticeMessage } from '../../core/notifications/notice';

export const PUBLISHED_NOTICE: NoticeMessage = {
  kind: 'success',
  text: 'Recette publiée : tout le monde peut la voir.',
};

export const reservedNotice = ({ visibility }: Pick<Recipe, 'visibility'>): NoticeMessage => ({
  kind: 'success',
  text:
    visibility.kind === 'group'
      ? `Recette réservée à «\u00a0${visibility.groupName}\u00a0».`
      : 'Recette réservée à un groupe.',
});

export function visibilityFailureNotice(cause: unknown): NoticeMessage {
  const error = toAppError(cause);
  if (error.kind === 'conflict' && error.code === 'RECIPE_NOT_PRIVATE') {
    return { kind: 'warning', text: 'Seule une recette privée peut être réservée à un groupe.' };
  }
  if (error.kind === 'not-found') return { kind: 'warning', text: 'Cette recette n’existe plus.' };
  return failureNotice(cause);
}
