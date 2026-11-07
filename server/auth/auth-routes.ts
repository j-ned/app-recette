import { Hono, type MiddlewareHandler } from 'hono';
import { z } from 'zod';
import { problem } from '../problem.js';
import type { AuthService } from './auth-service.js';

type PerMinuteLimit = (bucket: string, perMinute: number) => MiddlewareHandler;

const AUTH_ATTEMPTS_PER_MINUTE = 10;
/** Chaque envoi déclenche un email réel : budget plus serré que la connexion. */
const EMAIL_SENDS_PER_MINUTE = 5;

const SignUpNameSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Saisissez votre nom.')
    .max(60, 'Le nom ne doit pas dépasser 60 caractères.')
    .refine((name) => !/\p{Cc}/u.test(name), 'Le nom ne peut pas contenir de saut de ligne.')
    .refine(
      (name) => !/https?:\/\/|www\./i.test(name),
      'Le nom ne peut pas contenir d’adresse web.',
    ),
});

/** Better Auth lit aussi les formulaires : seul le JSON passe, pour que tout nom soit validé. */
const validSignUpName: MiddlewareHandler = async (c, next) => {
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
  const result = SignUpNameSchema.safeParse(body);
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

export function authRoutes(auth: AuthService, limit: PerMinuteLimit) {
  return new Hono()
    .post('/sign-in/email', limit('auth', AUTH_ATTEMPTS_PER_MINUTE))
    .post('/sign-in/social', limit('auth', AUTH_ATTEMPTS_PER_MINUTE))
    .post('/sign-up/email', limit('auth', AUTH_ATTEMPTS_PER_MINUTE), validSignUpName)
    .post('/reset-password', limit('auth', AUTH_ATTEMPTS_PER_MINUTE))
    .post('/send-verification-email', limit('auth-email', EMAIL_SENDS_PER_MINUTE))
    .post('/sign-in/magic-link', limit('auth-email', EMAIL_SENDS_PER_MINUTE))
    .post('/request-password-reset', limit('auth-email', EMAIL_SENDS_PER_MINUTE))
    .on(['GET', 'POST'], '*', (c) => auth.handler(c.req.raw));
}
