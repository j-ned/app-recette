import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

/** Corps d'erreur RFC 9457 : format stable, jamais de stack ni de message interne. */
export interface Problem {
  readonly title: string;
  readonly status: ContentfulStatusCode;
  readonly detail?: string;
  readonly code?: string;
  readonly errors?: readonly { readonly path: string; readonly message: string }[];
}

export function problem(c: Context, body: Problem): Response {
  return c.body(JSON.stringify({ type: 'about:blank', ...body }), body.status, {
    'content-type': 'application/problem+json; charset=utf-8',
  });
}
