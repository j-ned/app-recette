import type { AppError } from '../../../core/http/app-error';
import { ACCOUNT_SUSPENDED, authErrorMessage } from './auth-error-message';

export type SignInFailure =
  | { readonly source: 'password' | 'magic-link' | 'google'; readonly error: AppError }
  | { readonly source: 'return'; readonly code: string };

export function signInFailureMessage(failure: SignInFailure): string {
  switch (failure.source) {
    case 'return':
      return returnMessage(failure.code);
    case 'password':
      return authErrorMessage(failure.error, 'sign-in');
    case 'magic-link':
      return authErrorMessage(failure.error, 'send');
    case 'google':
      return failure.error.kind === 'not-found' && failure.error.code === 'PROVIDER_NOT_FOUND'
        ? 'La connexion Google est indisponible pour le moment.'
        : authErrorMessage(failure.error, 'sign-in');
  }
}

function returnMessage(code: string): string {
  switch (code) {
    case 'INVALID_TOKEN':
      return 'Ce lien de connexion n’est plus valide. Demandez-en un nouveau.';
    case 'BANNED_USER':
      return ACCOUNT_SUSPENDED;
    case 'second_factor_required':
      return 'Ce compte est protégé par la double authentification : connectez-vous avec votre email et votre mot de passe.';
    default:
      return authErrorMessage({ kind: 'server' }, 'sign-in');
  }
}
