import type { MiddlewareHandler } from 'hono';
import type { Clock } from './rate-limit.js';
import { requestIdOf } from './request-id.js';

const RESET_LINK_TOKEN = /^(\/api\/auth\/reset-password\/)[^/]+/;

/**
 * Chemin sans ce qui vaut identifiant : la chaîne de requête porte les jetons des liens envoyés
 * par email et les termes de recherche, et le lien de réinitialisation porte son jeton dans le
 * chemin.
 */
export function redactedPath(target: string): string {
  return (target.split('?')[0] ?? target).replace(RESET_LINK_TOKEN, '$1[masqué]');
}

/** Une ligne JSON par réponse, pour filtrer le journal et le relier à une erreur par `requestId`. */
export function accessLog(clock: Clock): MiddlewareHandler {
  return async (c, next) => {
    const startedAt = clock.now();
    await next();
    const line = JSON.stringify({
      method: c.req.method,
      path: redactedPath(c.req.path),
      status: c.res.status,
      durationMs: clock.now() - startedAt,
      requestId: requestIdOf(c),
    });
    // `info` est réservé au journal de sécurité JSON : le journal d'accès garde la sortie standard.
    // eslint-disable-next-line no-console -- sortie standard voulue, voir ci-dessus.
    console.log(line); // guardrail-allow: journal d'accès structuré, écrit sur la sortie standard.
  };
}
