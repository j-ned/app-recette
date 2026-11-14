import type { ConfirmationRequest } from '../../../core/dialogs/confirmation-request';

export const sessionsRevocationRequest = (name: string): ConfirmationRequest => ({
  title: `Révoquer les sessions de ${name} ?`,
  message: 'Toutes ses sessions seront fermées ; il sera déconnecté à sa prochaine action.',
  confirmLabel: 'Révoquer',
});

export const twoFactorRemovalRequest = (name: string): ConfirmationRequest => ({
  title: `Retirer la double authentification de ${name} ?`,
  message:
    'Son secret et ses codes de secours seront effacés et ses sessions fermées. Il se reconnectera avec son mot de passe et pourra la réactiver.',
  confirmLabel: 'Retirer',
});

export const accountDeletionRequest = (name: string): ConfirmationRequest => ({
  title: `Supprimer le compte de ${name} ?`,
  message:
    'Ses recettes, photos, favoris, commentaires et votes seront supprimés. Ses groupes passent à leur membre le plus ancien. Cette action est définitive.',
  confirmLabel: 'Supprimer',
});
