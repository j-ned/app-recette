import { failureNotice } from '../../core/http/failure-message';
import { toAppError } from '../../core/http/http-problem';
import { MAX_GROUPS_PER_USER } from '../../core/models/group.model';
import type { NoticeMessage } from '../../core/notifications/notice';

export function groupFailureNotice(cause: unknown): NoticeMessage {
  const error = toAppError(cause);
  if (error.kind === 'conflict' && error.code === 'GROUP_QUOTA_REACHED') {
    return {
      kind: 'warning',
      text: `Vous faites déjà partie de ${String(MAX_GROUPS_PER_USER)} groupes.`,
    };
  }
  return failureNotice(cause);
}
