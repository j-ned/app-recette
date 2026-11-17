import { failureNotice } from '../../core/http/failure-message';
import { toAppError } from '../../core/http/http-problem';
import type { NoticeMessage } from '../../core/notifications/notice';

const READ_ONLY_CODE = 'CONVERSATION_READ_ONLY';

export const isReadOnlyRefusal = (cause: unknown): boolean => {
  const error = toAppError(cause);
  return error.kind === 'conflict' && error.code === READ_ONLY_CODE;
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
