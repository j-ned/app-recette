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

export const copiedNotice = ({ visibility }: Pick<Recipe, 'visibility'>): NoticeMessage => ({
  kind: 'success',
  text:
    visibility.kind === 'group'
      ? `Recette copiée dans «\u00a0${visibility.groupName}\u00a0».`
      : 'Recette copiée dans un groupe.',
});

const CODED_FAILURES: ReadonlyMap<string, NoticeMessage> = new Map([
  [
    'RECIPE_NOT_PRIVATE',
    { kind: 'warning', text: 'Seule une recette privée peut être réservée à un groupe.' },
  ],
  [
    'RECIPE_NOT_PUBLIC',
    { kind: 'warning', text: 'Seule une recette publique peut être copiée dans un groupe.' },
  ],
  ['RECIPE_HIDDEN', { kind: 'warning', text: 'Une recette masquée ne peut pas être copiée.' }],
  [
    'PHOTO_UNAVAILABLE',
    {
      kind: 'error',
      text: 'La photo de cette recette est introuvable : la copie n’a pas été faite.',
    },
  ],
]);

export function visibilityFailureNotice(cause: unknown): NoticeMessage {
  const error = toAppError(cause);
  const coded = 'code' in error ? CODED_FAILURES.get(error.code) : undefined;
  if (coded !== undefined) return coded;
  if (error.kind === 'not-found') return { kind: 'warning', text: 'Cette recette n’existe plus.' };
  return failureNotice(cause);
}
