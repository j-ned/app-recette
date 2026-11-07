import { type Reply, networkFailure, refuse } from '../../auth/testing/auth-page.harness';

const problem = (status: number, title: string) => ({ type: 'about:blank', title, status });

export const LIST = { method: 'GET', url: '/api/recipes' };
export const CREATE = { method: 'POST', url: '/api/recipes' };
export const IMPORT = { method: 'POST', url: '/api/recipes/import-url' };
export const deletion = (id: string) => ({ method: 'DELETE', url: `/api/recipes/${id}` });

export interface WriteFailure {
  readonly label: string;
  readonly reply: Reply;
  readonly status: number;
  readonly message: string;
}

export const WRITE_FAILURES: readonly WriteFailure[] = [
  {
    label: '401 session absente',
    reply: refuse(401, problem(401, 'Authentification requise')),
    status: 401,
    message: 'Votre session a expiré. Connectez-vous pour continuer.',
  },
  {
    label: '403 refus',
    reply: refuse(403, problem(403, 'Requête refusée')),
    status: 403,
    message: 'Cette action ne vous est pas autorisée.',
  },
  {
    label: '429 avec Retry-After',
    reply: refuse(429, problem(429, 'Trop de requêtes'), { 'Retry-After': '30' }),
    status: 429,
    message: 'Trop de requêtes. Réessayez dans 30 secondes.',
  },
  {
    label: '429 sans Retry-After',
    reply: refuse(429, problem(429, 'Trop de requêtes')),
    status: 429,
    message: 'Trop de requêtes. Réessayez dans quelques instants.',
  },
  {
    label: '500 serveur',
    reply: refuse(500, problem(500, 'Erreur interne')),
    status: 500,
    message: 'Le service est indisponible. Réessayez plus tard.',
  },
  {
    label: '503 serveur',
    reply: refuse(503, null),
    status: 503,
    message: 'Le service est indisponible. Réessayez plus tard.',
  },
  {
    label: 'panne réseau',
    reply: networkFailure,
    status: 0,
    message: 'Connexion au serveur impossible. Vérifiez votre réseau.',
  },
];
