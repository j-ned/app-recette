import type { ConfirmationRequest } from '../../../core/dialogs/confirmation-request';

export const messageDeletionRequest = (): ConfirmationRequest => ({
  title: 'Supprimer ce message ?',
  message: 'Il disparaîtra pour vous deux. Cette action est définitive.',
  confirmLabel: 'Supprimer',
});
