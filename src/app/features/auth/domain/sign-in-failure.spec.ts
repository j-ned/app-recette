import type { AppError } from '../../../core/http/app-error';
import { type SignInFailure, signInFailureMessage } from './sign-in-failure';

const SIGN_IN_FAILED = 'La connexion a échoué. Réessayez plus tard.';
const SEND_FAILED = 'L’envoi a échoué. Réessayez plus tard.';
const GOOGLE_UNAVAILABLE = 'La connexion Google est indisponible pour le moment.';
const INVALID_LINK = 'Ce lien de connexion n’est plus valide. Demandez-en un nouveau.';
const SUSPENDED = 'Ce compte est suspendu. Vous ne pouvez plus vous connecter pour le moment.';

describe('signInFailureMessage', () => {
  describe('au retour d’un lien ou d’un fournisseur', () => {
    it('dit que le lien n’est plus valide pour INVALID_TOKEN', () => {
      expect(signInFailureMessage({ source: 'return', code: 'INVALID_TOKEN' })).toBe(INVALID_LINK);
    });

    it('demande la connexion par mot de passe à un compte protégé par la double authentification', () => {
      expect(signInFailureMessage({ source: 'return', code: 'second_factor_required' })).toBe(
        'Ce compte est protégé par la double authentification : connectez-vous avec votre email et votre mot de passe.',
      );
    });

    it('dit que le compte est suspendu pour BANNED_USER', () => {
      expect(signInFailureMessage({ source: 'return', code: 'BANNED_USER' })).toBe(SUSPENDED);
    });

    it.each(['', 'invalid_token', 'access_denied', '<b>pirate</b>'])(
      'annonce un échec de connexion générique pour le code « %s »',
      (code: string) => {
        expect(signInFailureMessage({ source: 'return', code })).toBe(SIGN_IN_FAILED);
      },
    );
  });

  describe('après une connexion par mot de passe', () => {
    it.each<[string, AppError, string]>([
      ['refusée', { kind: 'unauthenticated' }, 'Email ou mot de passe incorrect.'],
      [
        'sur une adresse non vérifiée',
        { kind: 'forbidden', code: 'EMAIL_NOT_VERIFIED' },
        'Confirmez votre adresse email avant de vous connecter.',
      ],
      ['en panne', { kind: 'server' }, SIGN_IN_FAILED],
      ['sur un compte banni', { kind: 'forbidden', code: 'BANNED_USER' }, SUSPENDED],
    ])('emploie le vocabulaire de la connexion quand elle est %s', (_case, error, expected) => {
      expect(signInFailureMessage({ source: 'password', error })).toBe(expected);
    });
  });

  describe('après une demande de lien', () => {
    it.each<[string, AppError, string]>([
      ['une panne', { kind: 'server' }, SEND_FAILED],
      ['une 401', { kind: 'unauthenticated' }, SEND_FAILED],
      [
        'une limite de débit',
        { kind: 'rate-limited', retryAfterSeconds: 30 },
        'Trop de tentatives. Réessayez dans 30 secondes.',
      ],
    ])('emploie le vocabulaire de l’envoi après %s', (_case, error, expected) => {
      expect(signInFailureMessage({ source: 'magic-link', error })).toBe(expected);
    });
  });

  describe('après une demande Google', () => {
    it('dit que Google est indisponible quand le fournisseur est introuvable', () => {
      const failure: SignInFailure = {
        source: 'google',
        error: { kind: 'not-found', code: 'PROVIDER_NOT_FOUND' },
      };

      expect(signInFailureMessage(failure)).toBe(GOOGLE_UNAVAILABLE);
    });

    it.each<[string, AppError, string]>([
      ['une 404 sans code', { kind: 'not-found' }, SIGN_IN_FAILED],
      ['une 404 d’un autre code', { kind: 'not-found', code: 'NOT_FOUND' }, SIGN_IN_FAILED],
      [
        'un refus portant le code fournisseur',
        { kind: 'forbidden', code: 'PROVIDER_NOT_FOUND' },
        SIGN_IN_FAILED,
      ],
      ['une panne', { kind: 'server' }, SIGN_IN_FAILED],
      [
        'une limite de débit',
        { kind: 'rate-limited', retryAfterSeconds: 30 },
        'Trop de tentatives. Réessayez dans 30 secondes.',
      ],
    ])('emploie le vocabulaire de la connexion après %s', (_case, error, expected) => {
      expect(signInFailureMessage({ source: 'google', error })).toBe(expected);
    });
  });
});
