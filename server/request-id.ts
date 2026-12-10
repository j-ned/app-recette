import type { Context, MiddlewareHandler } from 'hono';

const KEY = 'requestId';

/**
 * Relie une réponse à ses lignes de journal. L'identifiant est toujours tiré ici : un en-tête
 * fourni par le client lui laisserait écrire dans le journal.
 */
export const assignRequestId: MiddlewareHandler = async (c, next) => {
  const id = crypto.randomUUID();
  c.set(KEY, id);
  await next();
  c.header('x-request-id', id);
};

export function requestIdOf(c: Context): string | undefined {
  const id: unknown = c.get(KEY);
  return typeof id === 'string' ? id : undefined;
}
