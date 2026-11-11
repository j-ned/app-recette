import type { ConfirmationRequest } from '../../../core/dialogs/confirmation-request';

export function recipeDeletionRequest(title: string): ConfirmationRequest {
  return {
    title: `Supprimer « ${title} » ?`,
    message: 'Cette action est définitive.',
    confirmLabel: 'Supprimer',
  };
}
