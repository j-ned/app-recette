import type { AppError } from '../../../core/http/app-error';

const GENERIC_FAILURE = 'La connexion a échoué. Réessayez plus tard.';

export function authErrorMessage(error: AppError): string {
  switch (error.kind) {
    case 'unauthenticated':
      return 'Email ou mot de passe incorrect.';
    case 'forbidden':
      return error.code === 'EMAIL_NOT_VERIFIED'
        ? 'Confirmez votre adresse email avant de vous connecter.'
        : GENERIC_FAILURE;
    case 'rate-limited':
      return error.retryAfterSeconds === null
        ? 'Trop de tentatives. Réessayez dans quelques instants.'
        : `Trop de tentatives. Réessayez dans ${error.retryAfterSeconds} secondes.`;
    case 'invalid':
    case 'not-found':
    case 'network':
    case 'server':
      return GENERIC_FAILURE;
  }
}
