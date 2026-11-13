import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { moderationFailureNotice } from './moderation-notices';

const refusal = (
  status: number,
  error: object | null = null,
  headers: Record<string, string> = {},
) => new HttpErrorResponse({ status, error, headers: new HttpHeaders(headers) });

describe('moderationFailureNotice (échec d’une action de modération)', () => {
  it('avertit qu’un contenu introuvable n’existe plus', () => {
    expect(
      moderationFailureNotice(refusal(404, { title: 'Ressource introuvable', status: 404 })),
    ).toEqual({ kind: 'warning', text: 'Ce contenu n’existe plus.' });
  });

  it.each([
    {
      label: '401 session absente',
      cause: refusal(401, { title: 'Authentification requise', status: 401 }),
      notice: { kind: 'warning', text: 'Votre session a expiré. Connectez-vous pour continuer.' },
    },
    {
      label: '403 refus',
      cause: refusal(403, { title: 'Interdit', status: 403 }),
      notice: { kind: 'error', text: 'Cette action ne vous est pas autorisée.' },
    },
    {
      label: '429 avec Retry-After',
      cause: refusal(429, null, { 'Retry-After': '30' }),
      notice: { kind: 'warning', text: 'Trop de requêtes. Réessayez dans 30 secondes.' },
    },
    {
      label: '429 sans Retry-After',
      cause: refusal(429),
      notice: { kind: 'warning', text: 'Trop de requêtes. Réessayez dans quelques instants.' },
    },
    {
      label: 'panne réseau',
      cause: refusal(0),
      notice: { kind: 'error', text: 'Connexion au serveur impossible. Vérifiez votre réseau.' },
    },
    {
      label: '500 serveur',
      cause: refusal(500),
      notice: { kind: 'error', text: 'Le service est indisponible. Réessayez plus tard.' },
    },
  ])('rend le message générique d’un échec $label', ({ cause, notice }) => {
    expect(moderationFailureNotice(cause)).toEqual(notice);
  });
});
