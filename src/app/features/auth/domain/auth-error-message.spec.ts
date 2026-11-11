import type { AppError } from '../../../core/http/app-error';
import { type AuthAction, authErrorMessage } from './auth-error-message';

const SIGN_IN_FAILED = 'La connexion a échoué. Réessayez plus tard.';
const SIGN_UP_FAILED = 'L’inscription a échoué. Réessayez plus tard.';
const SEND_FAILED = 'L’envoi a échoué. Réessayez plus tard.';
const UPDATE_FAILED = 'La modification a échoué. Réessayez plus tard.';

describe('authErrorMessage', () => {
  it.each<[AuthAction, string]>([
    ['sign-in', SIGN_IN_FAILED],
    ['sign-up', SIGN_UP_FAILED],
    ['send', SEND_FAILED],
    ['update', UPDATE_FAILED],
  ])('annonce l’échec propre à « %s » après une erreur serveur', (action, expected) => {
    expect(authErrorMessage({ kind: 'server' }, action)).toBe(expected);
  });

  it.each<[AuthAction, string]>([
    ['sign-in', SIGN_IN_FAILED],
    ['sign-up', SIGN_UP_FAILED],
    ['send', SEND_FAILED],
    ['update', UPDATE_FAILED],
  ])('annonce l’échec propre à « %s » après une panne réseau', (action, expected) => {
    expect(authErrorMessage({ kind: 'network' }, action)).toBe(expected);
  });

  it('désigne les identifiants quand la connexion est refusée', () => {
    const error: AppError = { kind: 'unauthenticated', code: 'INVALID_EMAIL_OR_PASSWORD' };

    expect(authErrorMessage(error, 'sign-in')).toBe('Email ou mot de passe incorrect.');
  });

  it.each<[AuthAction, string]>([
    ['sign-up', SIGN_UP_FAILED],
    ['send', SEND_FAILED],
    ['update', UPDATE_FAILED],
  ])('ne parle pas d’identifiants après une 401 pour « %s »', (action, expected) => {
    const error: AppError = { kind: 'unauthenticated', code: 'INVALID_EMAIL_OR_PASSWORD' };

    expect(authErrorMessage(error, action)).toBe(expected);
  });

  it.each<[AuthAction, string]>([
    ['sign-up', SIGN_UP_FAILED],
    ['send', SEND_FAILED],
    ['update', UPDATE_FAILED],
  ])('ne parle pas de vérification d’email après une 403 pour « %s »', (action, expected) => {
    const error: AppError = { kind: 'forbidden', code: 'EMAIL_NOT_VERIFIED' };

    expect(authErrorMessage(error, action)).toBe(expected);
  });

  it.each<AuthAction>(['sign-in', 'verify'])(
    'dit que le compte est suspendu après une 403 BANNED_USER pour « %s »',
    (action) => {
      const error: AppError = { kind: 'forbidden', code: 'BANNED_USER' };

      expect(authErrorMessage(error, action)).toBe(
        'Ce compte est suspendu. Vous ne pouvez plus vous connecter pour le moment.',
      );
    },
  );

  it('annonce l’échec générique de la connexion après une 403 sans code connu', () => {
    expect(authErrorMessage({ kind: 'forbidden' }, 'sign-in')).toBe(SIGN_IN_FAILED);
  });
});
