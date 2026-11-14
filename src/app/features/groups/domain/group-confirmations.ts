import type { ConfirmationRequest } from '../../../core/dialogs/confirmation-request';
import type { GroupDetail } from '../../../core/models/group.model';
import { successorOf } from './group-view';

export const leaveRequest = (detail: GroupDetail): ConfirmationRequest => ({
  title: `Quitter « ${detail.name} » ?`,
  message: leaveMessage(detail),
  confirmLabel: 'Quitter',
});

function leaveMessage({ viewerRole, members }: GroupDetail): string {
  if (viewerRole === 'member') return 'Vous n’y aurez plus accès.';
  const owner = members.find((member) => member.role === 'owner');
  const heir = owner === undefined ? null : successorOf(members, owner.id);
  return heir === null
    ? 'Vous êtes le dernier membre : le groupe sera supprimé.'
    : `La propriété passera à ${heir.name}.`;
}

export const memberRemovalRequest = (name: string): ConfirmationRequest => ({
  title: `Retirer ${name} du groupe ?`,
  message: 'Cette personne n’aura plus accès au groupe.',
  confirmLabel: 'Retirer',
});

export const groupDeletionRequest = (name: string): ConfirmationRequest => ({
  title: `Supprimer « ${name} » ?`,
  message: 'Ses membres en perdront l’accès. Cette action est définitive.',
  confirmLabel: 'Supprimer',
});

const LINK_STOPS_WORKING = 'Le lien actuel cessera de fonctionner.';

export const linkReplacementRequest = (): ConfirmationRequest => ({
  title: 'Remplacer le lien d’invitation ?',
  message: LINK_STOPS_WORKING,
  confirmLabel: 'Remplacer le lien',
});

export const linkRevocationRequest = (): ConfirmationRequest => ({
  title: 'Révoquer le lien d’invitation ?',
  message: LINK_STOPS_WORKING,
  confirmLabel: 'Révoquer',
});
