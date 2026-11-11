import type { AppError } from '../../../core/http/app-error';

export type AuthAction = 'sign-in' | 'sign-up' | 'send' | 'update' | 'verify';

const GENERIC_FAILURE: Readonly<Record<AuthAction, string>> = {
  'sign-in': 'La connexion a échoué. Réessayez plus tard.',
  'sign-up': 'L’inscription a échoué. Réessayez plus tard.',
  send: 'L’envoi a échoué. Réessayez plus tard.',
  update: 'La modification a échoué. Réessayez plus tard.',
  verify: 'La vérification a échoué. Réessayez plus tard.',
};

/** Sans motif ni échéance : le motif est une note interne de l'administration. */
export const ACCOUNT_SUSPENDED =
  'Ce compte est suspendu. Vous ne pouvez plus vous connecter pour le moment.';

export function authErrorMessage(error: AppError, action: AuthAction): string {
  switch (error.kind) {
    case 'rate-limited':
      return error.retryAfterSeconds === null
        ? 'Trop de tentatives. Réessayez dans quelques instants.'
        : `Trop de tentatives. Réessayez dans ${error.retryAfterSeconds} secondes.`;
    case 'unauthenticated':
      return action === 'sign-in' ? 'Email ou mot de passe incorrect.' : GENERIC_FAILURE[action];
    case 'forbidden':
      if (error.code === 'BANNED_USER') return ACCOUNT_SUSPENDED;
      return action === 'sign-in' && error.code === 'EMAIL_NOT_VERIFIED'
        ? 'Confirmez votre adresse email avant de vous connecter.'
        : GENERIC_FAILURE[action];
    case 'invalid':
    case 'not-found':
    case 'conflict':
    case 'network':
    case 'server':
      return GENERIC_FAILURE[action];
  }
}
