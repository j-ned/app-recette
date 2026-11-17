import { failureNotice } from '../../core/http/failure-message';
import { toAppError } from '../../core/http/http-problem';
import type { NoticeMessage } from '../../core/notifications/notice';

const READ_ONLY_CODE = 'CONVERSATION_READ_ONLY';
const RECIPE_UNAVAILABLE_CODE = 'RECIPE_UNAVAILABLE';

export const MESSAGE_NOTICES = {
  removed: { kind: 'success', text: 'Message supprimé.' },
  messageGone: { kind: 'warning', text: 'Ce message n’existe plus.' },
} as const satisfies Record<string, NoticeMessage>;

export const isReadOnlyRefusal = (cause: unknown): boolean => {
  const error = toAppError(cause);
  return error.kind === 'conflict' && error.code === READ_ONLY_CODE;
};

export const isRecipeRefusal = (cause: unknown): boolean => {
  const error = toAppError(cause);
  return error.kind === 'invalid' && error.code === RECIPE_UNAVAILABLE_CODE;
};

export function messageFailureNotice(cause: unknown): NoticeMessage {
  if (isReadOnlyRefusal(cause)) {
    return {
      kind: 'warning',
      text: 'Vous ne partagez plus de groupe avec cette personne : la conversation est en lecture seule.',
    };
  }
  return failureNotice(cause);
}
