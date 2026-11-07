import type { AppError } from '../../../core/http/app-error';
import { authErrorMessage } from './auth-error-message';

export type SignInFailure =
  | { readonly source: 'password' | 'magic-link' | 'google'; readonly error: AppError }
  | { readonly source: 'return'; readonly code: string };

export function signInFailureMessage(failure: SignInFailure): string {
  switch (failure.source) {
    case 'return':
      return failure.code === 'INVALID_TOKEN'
        ? 'Ce lien de connexion n’est plus valide. Demandez-en un nouveau.'
        : authErrorMessage({ kind: 'server' }, 'sign-in');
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
