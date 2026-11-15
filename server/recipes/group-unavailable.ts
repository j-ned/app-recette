import type { Context } from 'hono';
import { problem } from '../problem.js';

/** Même réponse pour un groupe inconnu, d'un autre ou quitté : rien ne révèle son existence. */
export function groupUnavailable(c: Context): Response {
  return problem(c, { title: 'Groupe indisponible', status: 422, code: 'GROUP_UNAVAILABLE' });
}
