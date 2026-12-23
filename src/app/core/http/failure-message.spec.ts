import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import type { NoticeMessage } from '../notifications/notice';
import { failureMessage, failureNotice } from './failure-message';

const httpError = (status: number, error: unknown, headers: Record<string, string> = {}) =>
  new HttpErrorResponse({ status, error, headers: new HttpHeaders(headers) });

const problem = (status: number, extra: object = {}) => ({
  type: 'about:blank',
  title: 'Refus',
  status,
  ...extra,
});

interface Case {
  readonly label: string;
  readonly cause: unknown;
  readonly notice: NoticeMessage;
}

const CASES: readonly Case[] = [
  {
    label: 'une session expirée (401)',
    cause: httpError(401, problem(401)),
    notice: { kind: 'warning', text: 'Votre session a expiré. Connectez-vous pour continuer.' },
  },
  {
    label: 'une action interdite (403)',
    cause: httpError(403, problem(403)),
    notice: { kind: 'error', text: 'Cette action ne vous est pas autorisée.' },
  },
  {
    label: 'trop de requêtes avec un délai de 30 s (429)',
    cause: httpError(429, problem(429), { 'Retry-After': '30' }),
    notice: { kind: 'warning', text: 'Trop de requêtes. Réessayez dans 30 secondes.' },
  },
  {
    label: 'trop de requêtes avec un délai de 1 s (429)',
    cause: httpError(429, problem(429), { 'Retry-After': '1' }),
    notice: { kind: 'warning', text: 'Trop de requêtes. Réessayez dans 1 seconde.' },
  },
  {
    label: 'trop de requêtes sans délai connu (429)',
    cause: httpError(429, problem(429)),
    notice: { kind: 'warning', text: 'Trop de requêtes. Réessayez dans quelques instants.' },
  },
  {
    label: 'une photo reçue différente de celle envoyée (IMAGE_TOO_LARGE)',
    cause: httpError(422, problem(422, { code: 'IMAGE_TOO_LARGE' })),
    notice: { kind: 'error', text: 'La photo reçue ne correspond pas à celle envoyée.' },
  },
  {
    label: 'une photo refusée (IMAGE_REJECTED)',
    cause: httpError(422, problem(422, { code: 'IMAGE_REJECTED' })),
    notice: {
      kind: 'warning',
      text: 'La photo a été refusée : ce n’est pas une image JPEG ou WebP valide.',
    },
  },
  {
    label: 'une photo envoyée qui n’est plus disponible (UPLOAD_NOT_FOUND)',
    cause: httpError(422, problem(422, { code: 'UPLOAD_NOT_FOUND' })),
    notice: {
      kind: 'warning',
      text: 'La photo envoyée n’est plus disponible. Envoyez-la à nouveau.',
    },
  },
  {
    label: 'une photo pas encore arrivée (UPLOAD_INCOMPLETE)',
    cause: httpError(422, problem(422, { code: 'UPLOAD_INCOMPLETE' })),
    notice: {
      kind: 'warning',
      text: 'La photo n’a pas fini d’arriver. Réessayez dans un instant.',
    },
  },
  {
    label: 'un refus de photo dont le code l’emporte sur le détail',
    cause: httpError(422, problem(422, { code: 'IMAGE_TOO_LARGE', detail: 'Trop lourde.' })),
    notice: { kind: 'error', text: 'La photo reçue ne correspond pas à celle envoyée.' },
  },
  {
    label: 'un refus 422 accompagné d’un détail montrable',
    cause: httpError(422, problem(422, { detail: 'Aucune recette trouvée sur cette page.' })),
    notice: { kind: 'warning', text: 'Aucune recette trouvée sur cette page.' },
  },
  {
    label: 'un refus 400 au code inconnu accompagné d’un détail',
    cause: httpError(400, problem(400, { code: 'AUTRE_CODE', detail: 'Lien non pris en charge.' })),
    notice: { kind: 'warning', text: 'Lien non pris en charge.' },
  },
  {
    label: 'un refus 400 sans code ni détail',
    cause: httpError(400, problem(400)),
    notice: { kind: 'error', text: 'La demande a été refusée par le serveur.' },
  },
  {
    label: 'un refus 422 sans corps',
    cause: httpError(422, null),
    notice: { kind: 'error', text: 'La demande a été refusée par le serveur.' },
  },
  {
    label: 'un refus 422 au détail vide',
    cause: httpError(422, problem(422, { detail: '' })),
    notice: { kind: 'error', text: 'La demande a été refusée par le serveur.' },
  },
  {
    label: 'un import lancé alors qu’un autre du même compte est en cours (IMPORT_ALREADY_RUNNING)',
    cause: httpError(429, problem(429, { code: 'IMPORT_ALREADY_RUNNING' })),
    notice: {
      kind: 'warning',
      text: 'Un import est déjà en cours. Attendez qu’il se termine.',
    },
  },
  {
    label: 'un serveur qui a trop d’imports en cours (IMPORT_SATURATED)',
    cause: httpError(503, problem(503, { code: 'IMPORT_SATURATED' })),
    notice: { kind: 'warning', text: 'Trop d’imports en cours. Réessayez dans un instant.' },
  },
  {
    label: 'une recette introuvable (404)',
    cause: httpError(404, problem(404)),
    notice: { kind: 'error', text: 'La recette demandée est introuvable.' },
  },
  {
    label: 'un conflit avec l’état actuel (409)',
    cause: httpError(409, problem(409)),
    notice: {
      kind: 'warning',
      text: 'La demande est en conflit avec l’état actuel. Rechargez la page.',
    },
  },
  {
    label: 'une panne réseau (statut 0)',
    cause: httpError(0, new ProgressEvent('error')),
    notice: { kind: 'error', text: 'Connexion au serveur impossible. Vérifiez votre réseau.' },
  },
  {
    label: 'une erreur serveur (500)',
    cause: httpError(500, problem(500)),
    notice: { kind: 'error', text: 'Le service est indisponible. Réessayez plus tard.' },
  },
  {
    label: 'un corps trop volumineux (413)',
    cause: httpError(413, null),
    notice: { kind: 'error', text: 'Le service est indisponible. Réessayez plus tard.' },
  },
  {
    label: 'une cause qui n’est pas une réponse HTTP',
    cause: new Error('réponse non conforme'),
    notice: { kind: 'error', text: 'Le service est indisponible. Réessayez plus tard.' },
  },
];

describe('failureNotice', () => {
  it.each(CASES)('classe $label', ({ cause, notice }: Case) => {
    expect(failureNotice(cause)).toEqual(notice);
  });
});

describe('failureMessage', () => {
  it.each(CASES)('rend le texte de la notice pour $label', ({ cause }: Case) => {
    expect(failureMessage(cause)).toBe(failureNotice(cause).text);
  });
});
