import type { AppError } from '../../../core/http/app-error';
import { authErrorMessage } from '../../auth/domain/auth-error-message';

export type SecurityFailure =
  | { readonly kind: 'reauth-required' }
  | { readonly kind: 'wrong-current-password'; readonly message: string }
  | { readonly kind: 'wrong-code'; readonly message: string }
  | { readonly kind: 'refused'; readonly message: string };

// Better Auth répond 400 `SESSION_EXPIRED` à une suppression de compte sur une session trop ancienne.
const isReauthRequest = (error: AppError): boolean =>
  (error.kind === 'forbidden' &&
    (error.code === 'REAUTH_REQUIRED' || error.code === 'SESSION_NOT_FRESH')) ||
  (error.kind === 'invalid' && error.code === 'SESSION_EXPIRED');

export function securityFailure(error: AppError): SecurityFailure {
  if (isReauthRequest(error)) {
    return { kind: 'reauth-required' };
  }
  if (error.kind === 'invalid' && error.code === 'INVALID_PASSWORD') {
    return { kind: 'wrong-current-password', message: 'Le mot de passe actuel est incorrect.' };
  }
  if (error.kind === 'unauthenticated' && error.code === 'INVALID_CODE') {
    return {
      kind: 'wrong-code',
      message: 'Code incorrect. Vérifiez votre application et réessayez.',
    };
  }
  if (error.kind === 'conflict' && error.code === 'TWO_FACTOR_REQUIRES_PASSWORD') {
    return {
      kind: 'refused',
      message: 'Désactivez d’abord la double authentification : elle exige votre mot de passe.',
    };
  }
  if (error.kind === 'conflict' && error.code === 'CURRENT_SESSION') {
    return {
      kind: 'refused',
      message: 'Vous ne pouvez pas déconnecter ici l’appareil que vous utilisez.',
    };
  }
  if (error.kind === 'invalid' && error.code === 'FAILED_TO_UNLINK_LAST_ACCOUNT') {
    return {
      kind: 'refused',
      message: 'Vous ne pouvez pas délier votre dernière méthode de connexion.',
    };
  }
  return { kind: 'refused', message: refusalMessage(error) };
}

/** Message à annoncer dans la section : la ré-authentification et les refus de champ s'affichent ailleurs. */
export function alertMessageOf(failure: SecurityFailure): string | null {
  return failure.kind === 'refused' ? failure.message : null;
}

export function refusalMessage(error: AppError): string {
  return (
    (error.kind === 'invalid' ? error.errors[0]?.message : undefined) ??
    authErrorMessage(error, 'update')
  );
}

export function googleLinkFailureMessage(error: AppError): string {
  if (error.kind === 'not-found' && error.code === 'PROVIDER_NOT_FOUND') {
    return 'La connexion Google est indisponible pour le moment.';
  }
  return error.kind === 'rate-limited'
    ? authErrorMessage(error, 'update')
    : 'La liaison avec Google a échoué. Réessayez plus tard.';
}

const RETURN_FAILED = 'La connexion a échoué. Réessayez plus tard.';
const EXPIRED_LINK = 'Ce lien n’est plus valide. Demandez-en un nouveau.';
const OTHER_ACCOUNT_LINK =
  'Ce lien ne correspond pas au compte connecté. Ouvrez-le depuis le navigateur où vous êtes connecté.';
/** Codes renvoyés en `?error=` par la liaison Google et par les liens reçus par email (ré-authentification, changement d'adresse). */
const RETURN_MESSAGES: ReadonlyMap<string, string> = new Map([
  [
    'email_does_not_match',
    'Ce compte Google n’utilise pas la même adresse email que votre compte.',
  ],
  ['account_already_linked_to_different_user', 'Ce compte Google est déjà lié à un autre compte.'],
  ['INVALID_TOKEN', EXPIRED_LINK],
  ['EXPIRED_TOKEN', EXPIRED_LINK],
  ['TOKEN_EXPIRED', EXPIRED_LINK],
  ['INVALID_USER', OTHER_ACCOUNT_LINK],
  ['USER_NOT_FOUND', OTHER_ACCOUNT_LINK],
]);

/** Le code vient de l'URL : seul un message connu est affiché, jamais la valeur reçue. */
export function returnErrorMessage(code: string): string {
  return RETURN_MESSAGES.get(code) ?? RETURN_FAILED;
}
