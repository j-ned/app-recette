import { Hono, type MiddlewareHandler } from 'hono';
import { z } from 'zod';
import { UpdateUserSchema } from '../../src/app/core/models/account.model.js';
import { UserNameSchema } from '../../src/app/core/models/user-name.model.js';
import { jsonBodyMatching } from '../json-body.js';
import type { AuthService } from './auth-service.js';

type PerMinuteLimit = (bucket: string, perMinute: number) => MiddlewareHandler;

interface AuthLimits {
  readonly limit: PerMinuteLimit;
  /** Budget partagé par la connexion et les essais de mot de passe. */
  readonly authLimit: MiddlewareHandler;
  readonly writeLimit: MiddlewareHandler;
}

/** Chaque envoi déclenche un email réel : budget plus serré que la connexion. */
const EMAIL_SENDS_PER_MINUTE = 5;

/** S'ajoute aux 5 essais par défi et au verrou de compte du plugin : borne le balayage par IP. */
const SECOND_FACTOR_CHECKS_PER_MINUTE = 10;

/** ADR-0008 : pas d'appareil de confiance, `trustDevice` est refusé plutôt qu'ignoré. */
const SecondFactorCodeSchema = z.strictObject({ code: z.string() });

const SignUpNameSchema = z.object({ name: UserNameSchema });

export function authRoutes(auth: AuthService, { limit, authLimit, writeLimit }: AuthLimits) {
  const secondFactorLimit = limit('second-factor', SECOND_FACTOR_CHECKS_PER_MINUTE);
  return new Hono()
    .post('/sign-in/email', authLimit)
    .post('/sign-in/social', authLimit)
    .post('/sign-up/email', authLimit, jsonBodyMatching(SignUpNameSchema))
    .post('/update-user', writeLimit, jsonBodyMatching(UpdateUserSchema))
    .post('/change-password', authLimit)
    .post('/link-social', authLimit)
    .post('/unlink-account', authLimit)
    .post('/revoke-other-sessions', writeLimit)
    .post('/revoke-session', writeLimit)
    .post('/revoke-sessions', writeLimit)
    .post('/reset-password', authLimit)
    .post('/send-verification-email', limit('auth-email', EMAIL_SENDS_PER_MINUTE))
    .post('/sign-in/magic-link', limit('auth-email', EMAIL_SENDS_PER_MINUTE))
    .post('/request-password-reset', limit('auth-email', EMAIL_SENDS_PER_MINUTE))
    .post('/change-email', limit('auth-email', EMAIL_SENDS_PER_MINUTE))
    .post('/two-factor/verify-totp', secondFactorLimit, jsonBodyMatching(SecondFactorCodeSchema))
    .post(
      '/two-factor/verify-backup-code',
      secondFactorLimit,
      jsonBodyMatching(SecondFactorCodeSchema),
    )
    .post('/two-factor/verify-otp', secondFactorLimit)
    .post('/two-factor/send-otp', secondFactorLimit)
    .on(['GET', 'POST'], '*', (c) => auth.handler(c.req.raw));
}
