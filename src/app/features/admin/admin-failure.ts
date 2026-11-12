import { failureNotice } from '../../core/http/failure-message';
import { toAppError } from '../../core/http/http-problem';
import type { NoticeMessage } from '../../core/notifications/notice';

const REFUSED_TARGETS: ReadonlySet<string> = new Set(['SELF_TARGET', 'ADMIN_TARGET']);

export function adminFailureNotice(cause: unknown): NoticeMessage {
  const error = toAppError(cause);
  if (error.kind === 'not-found') return { kind: 'warning', text: 'Ce compte n’existe plus.' };
  if (error.kind === 'forbidden' && error.code !== undefined && REFUSED_TARGETS.has(error.code)) {
    return { kind: 'error', text: 'Cette action est impossible sur ce compte.' };
  }
  if (error.kind === 'conflict' && error.code === 'TWO_FACTOR_NOT_ENABLED') {
    return { kind: 'info', text: 'La double authentification n’est déjà plus active.' };
  }
  return failureNotice(cause);
}
