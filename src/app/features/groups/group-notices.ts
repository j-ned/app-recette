import { failureNotice } from '../../core/http/failure-message';
import { toAppError } from '../../core/http/http-problem';
import { type LeftGroup, MAX_GROUPS_PER_USER } from '../../core/models/group.model';
import type { NoticeMessage } from '../../core/notifications/notice';

export const GROUP_NOTICES = {
  groupGone: {
    kind: 'warning',
    text: 'Ce groupe n’existe plus ou vous n’en faites plus partie.',
  },
  memberGone: { kind: 'info', text: 'Cette personne ne fait plus partie du groupe.' },
  updated: { kind: 'success', text: 'Groupe modifié.' },
  deleted: { kind: 'success', text: 'Groupe supprimé.' },
  linkIssued: { kind: 'success', text: 'Lien d’invitation créé.' },
  linkCopied: { kind: 'success', text: 'Lien copié.' },
  linkRevoked: { kind: 'success', text: 'Lien révoqué.' },
} as const satisfies Record<string, NoticeMessage>;

export const leftNotice = (name: string, { outcome }: LeftGroup): NoticeMessage => ({
  kind: 'success',
  text:
    outcome === 'left'
      ? `Vous avez quitté « ${name} ».`
      : `« ${name} » a été supprimé : vous en étiez le dernier membre.`,
});

export const memberRemovedNotice = (name: string): NoticeMessage => ({
  kind: 'success',
  text: `${name} a été retiré du groupe.`,
});

export function groupFailureNotice(cause: unknown): NoticeMessage {
  const error = toAppError(cause);
  if (error.kind === 'conflict' && error.code === 'GROUP_QUOTA_REACHED') {
    return {
      kind: 'warning',
      text: `Vous faites déjà partie de ${String(MAX_GROUPS_PER_USER)} groupes.`,
    };
  }
  if (error.kind === 'forbidden' && error.code === 'GROUP_OWNER_ONLY') {
    return { kind: 'warning', text: 'Action réservée au propriétaire du groupe.' };
  }
  return failureNotice(cause);
}
