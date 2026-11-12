import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { adminFailureNotice } from './admin-failure';

const refusal = (
  status: number,
  error: object | null = null,
  headers: Record<string, string> = {},
) => new HttpErrorResponse({ status, error, headers: new HttpHeaders(headers) });

describe('adminFailureNotice (échec d’une action d’administration)', () => {
  it('avertit qu’un compte introuvable n’existe plus', () => {
    expect(
      adminFailureNotice(refusal(404, { title: 'Ressource introuvable', status: 404 })),
    ).toEqual({ kind: 'warning', text: 'Ce compte n’existe plus.' });
  });

  it.each(['SELF_TARGET', 'ADMIN_TARGET'])(
    'signale une action impossible sur ce compte pour le refus %s',
    (code) => {
      expect(
        adminFailureNotice(refusal(403, { code, title: 'Action impossible', status: 403 })),
      ).toEqual({ kind: 'error', text: 'Cette action est impossible sur ce compte.' });
    },
  );

  it('rend le message générique d’un refus 403 sans code', () => {
    expect(adminFailureNotice(refusal(403, { title: 'Interdit', status: 403 }))).toEqual({
      kind: 'error',
      text: 'Cette action ne vous est pas autorisée.',
    });
  });

  it('annonce le délai d’attente d’une limite de débit', () => {
    expect(adminFailureNotice(refusal(429, null, { 'Retry-After': '30' }))).toEqual({
      kind: 'warning',
      text: 'Trop de requêtes. Réessayez dans 30 secondes.',
    });
  });

  it('signale une connexion impossible au serveur', () => {
    expect(adminFailureNotice(refusal(0))).toEqual({
      kind: 'error',
      text: 'Connexion au serveur impossible. Vérifiez votre réseau.',
    });
  });

  it('signale un service indisponible sur une erreur serveur', () => {
    expect(adminFailureNotice(refusal(500))).toEqual({
      kind: 'error',
      text: 'Le service est indisponible. Réessayez plus tard.',
    });
  });

  it('informe qu’une double authentification est déjà retirée', () => {
    expect(
      adminFailureNotice(
        refusal(409, { code: 'TWO_FACTOR_NOT_ENABLED', title: 'Conflit', status: 409 }),
      ),
    ).toEqual({ kind: 'info', text: 'La double authentification n’est déjà plus active.' });
  });

  it('rend le message générique d’un conflit sans code', () => {
    expect(adminFailureNotice(refusal(409, { title: 'Conflit', status: 409 }))).toEqual({
      kind: 'warning',
      text: 'La demande est en conflit avec l’état actuel. Rechargez la page.',
    });
  });
});
