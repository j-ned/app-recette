import { Hono, type MiddlewareHandler } from 'hono';
import type { AuthService } from './auth-service';

type PerMinuteLimit = (bucket: string, perMinute: number) => MiddlewareHandler;

const SIGN_IN_OR_UP_PER_MINUTE = 10;
/** Chaque envoi déclenche un email réel : budget plus serré que la connexion. */
const EMAIL_SENDS_PER_MINUTE = 5;

export function authRoutes(auth: AuthService, limit: PerMinuteLimit) {
  return new Hono()
    .post('/sign-in/email', limit('auth', SIGN_IN_OR_UP_PER_MINUTE))
    .post('/sign-up/email', limit('auth', SIGN_IN_OR_UP_PER_MINUTE))
    .post('/send-verification-email', limit('auth-email', EMAIL_SENDS_PER_MINUTE))
    .on(['GET', 'POST'], '*', (c) => auth.handler(c.req.raw));
}
