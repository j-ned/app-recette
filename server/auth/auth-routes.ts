import { Hono, type MiddlewareHandler } from 'hono';
import { z } from 'zod';
import { UpdateUserSchema } from '../../src/app/core/models/account.model.js';
import { UserNameSchema } from '../../src/app/core/models/user-name.model.js';
import { problem } from '../problem.js';
import type { AuthService } from './auth-service.js';

type PerMinuteLimit = (bucket: string, perMinute: number) => MiddlewareHandler;

const AUTH_ATTEMPTS_PER_MINUTE = 10;
/** Chaque envoi déclenche un email réel : budget plus serré que la connexion. */
const EMAIL_SENDS_PER_MINUTE = 5;

const SignUpNameSchema = z.object({ name: UserNameSchema });

/** Better Auth lit aussi les formulaires : seul le JSON passe, pour que tout corps soit validé. */
const jsonBodyMatching =
  (schema: z.ZodType): MiddlewareHandler =>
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
    return next();
  };

export function authRoutes(
  auth: AuthService,
  limit: PerMinuteLimit,
  writeLimit: MiddlewareHandler,
) {
  return new Hono()
    .post('/sign-in/email', limit('auth', AUTH_ATTEMPTS_PER_MINUTE))
    .post('/sign-in/social', limit('auth', AUTH_ATTEMPTS_PER_MINUTE))
    .post(
      '/sign-up/email',
      limit('auth', AUTH_ATTEMPTS_PER_MINUTE),
      jsonBodyMatching(SignUpNameSchema),
    )
    .post('/update-user', writeLimit, jsonBodyMatching(UpdateUserSchema))
    .post('/reset-password', limit('auth', AUTH_ATTEMPTS_PER_MINUTE))
    .post('/send-verification-email', limit('auth-email', EMAIL_SENDS_PER_MINUTE))
    .post('/sign-in/magic-link', limit('auth-email', EMAIL_SENDS_PER_MINUTE))
    .post('/request-password-reset', limit('auth-email', EMAIL_SENDS_PER_MINUTE))
    .on(['GET', 'POST'], '*', (c) => auth.handler(c.req.raw));
}
