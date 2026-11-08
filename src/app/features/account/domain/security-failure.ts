import type { AppError } from '../../../core/http/app-error';
import { authErrorMessage } from '../../auth/domain/auth-error-message';

export type SecurityFailure =
  | { readonly kind: 'reauth-required' }
  | { readonly kind: 'wrong-current-password'; readonly message: string }
  | { readonly kind: 'refused'; readonly message: string };

export function securityFailure(error: AppError): SecurityFailure {
  if (error.kind === 'forbidden' && error.code === 'REAUTH_REQUIRED') {
    return { kind: 'reauth-required' };
  }
  if (error.kind === 'invalid' && error.code === 'INVALID_PASSWORD') {
    return { kind: 'wrong-current-password', message: 'Le mot de passe actuel est incorrect.' };
  }
  if (error.kind === 'conflict' && error.code === 'CURRENT_SESSION') {
    return {
      kind: 'refused',
      message: 'Vous ne pouvez pas déconnecter ici l’appareil que vous utilisez.',
    };
  }
  return { kind: 'refused', message: refusalMessage(error) };
}

export function refusalMessage(error: AppError): string {
  return (
    (error.kind === 'invalid' ? error.errors[0]?.message : undefined) ??
    authErrorMessage(error, 'update')
  );
}
