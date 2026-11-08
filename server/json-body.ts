import type { MiddlewareHandler } from 'hono';
import type { z } from 'zod';
import { problem } from './problem.js';

interface JsonBodyEnv<T> {
  readonly Variables: { readonly jsonBody: T };
}

/**
 * Seul le JSON passe, pour que tout corps soit validé (Better Auth lit aussi les formulaires).
 * Le corps est lu sur un clone : un gestionnaire en aval peut relire la requête brute.
 */
export const jsonBodyMatching =
  <T extends z.ZodType>(schema: T): MiddlewareHandler<JsonBodyEnv<z.output<T>>> =>
  async (c, next) => {
    if (!(c.req.header('content-type') ?? '').toLowerCase().startsWith('application/json')) {
      return problem(c, { title: 'Format de requête non pris en charge', status: 415 });
    }
    let body: unknown;
    try {
      body = await c.req.raw.clone().json();
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      return problem(c, { title: 'Requête invalide', status: 400 });
    }
    const result = schema.safeParse(body);
    if (!result.success) {
      return problem(c, {
        title: 'Requête invalide',
        status: 400,
        errors: result.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }
    c.set('jsonBody', result.data);
    await next();
    return undefined;
  };
