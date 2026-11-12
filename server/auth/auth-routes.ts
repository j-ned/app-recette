import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { z } from 'zod';
import { UpdateUserSchema } from '../../src/app/core/models/account.model.js';
import { UserNameSchema } from '../../src/app/core/models/user-name.model.js';
import { jsonBodyMatching } from '../json-body.js';
import { problem } from '../problem.js';
import type { SecurityAudit } from '../security-log.js';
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

/** Pas d'appareil de confiance : `trustDevice` est refusé plutôt qu'ignoré. */
const SecondFactorCodeSchema = z.strictObject({ code: z.string() });

const SignUpNameSchema = z.object({ name: UserNameSchema });

const UnlinkAccountSchema = z.object({ accountId: z.string() });

/** Sans mot de passe, la 2FA ne pourrait plus être désactivée : il reste lié tant qu'elle est active. */
const keepsPasswordUnderTwoFactor =
  (
    auth: AuthService,
  ): MiddlewareHandler<{ Variables: { jsonBody: z.output<typeof UnlinkAccountSchema> } }> =>
  async (c, next) => {
    const { twoFactorEnabled, credentialAccountId } = await auth.credentialGuard(c.req.raw.headers);
    if (twoFactorEnabled && c.var.jsonBody.accountId === credentialAccountId) {
      return problem(c, {
        title: 'Double authentification active',
        status: 409,
        code: 'TWO_FACTOR_REQUIRES_PASSWORD',
      });
    }
    await next();
    return undefined;
  };

const DeleteUserSchema = z.object({ password: z.string().optional() });

/** Un compte qui a un mot de passe le prouve : une session fraîche ne suffit pas. */
const requiresPasswordWhenSet =
  (
    auth: AuthService,
  ): MiddlewareHandler<{ Variables: { jsonBody: z.output<typeof DeleteUserSchema> } }> =>
  async (c, next) => {
    const { credentialAccountId } = await auth.credentialGuard(c.req.raw.headers);
    const password = c.var.jsonBody.password ?? '';
    if (credentialAccountId !== null && password === '') {
      return problem(c, {
        title: 'Mot de passe requis',
        status: 400,
        code: 'PASSWORD_REQUIRED',
      });
    }
    await next();
    return undefined;
  };

/** Monté en joker : un endpoint ajouté au plugin admin par une montée de version reste fermé. */
const closedEndpoint = (c: Context) => problem(c, { title: 'Ressource introuvable', status: 404 });

export function authRoutes(
  auth: AuthService,
  { limit, authLimit, writeLimit }: AuthLimits,
  { audit, passwordlessSignIn }: SecurityAudit,
) {
  const secondFactorLimit = limit('second-factor', SECOND_FACTOR_CHECKS_PER_MINUTE);
  return new Hono()
    .post('/sign-in/email', authLimit)
    .post('/sign-in/social', passwordlessSignIn, authLimit)
    .get('/magic-link/verify', passwordlessSignIn)
    .get('/verify-email', passwordlessSignIn)
    .on(['GET', 'POST'], '/callback/:id', passwordlessSignIn)
    .post('/sign-up/email', authLimit, jsonBodyMatching(SignUpNameSchema))
    .post('/update-user', writeLimit, jsonBodyMatching(UpdateUserSchema))
    .post('/change-password', audit('password-change'), authLimit)
    .post('/link-social', audit('login-method-link'), authLimit)
    .post(
      '/unlink-account',
      audit('login-method-unlink'),
      authLimit,
      jsonBodyMatching(UnlinkAccountSchema),
      keepsPasswordUnderTwoFactor(auth),
    )
    .post(
      '/delete-user',
      audit('account-delete'),
      authLimit,
      jsonBodyMatching(DeleteUserSchema),
      requiresPasswordWhenSet(auth),
    )
    .post('/two-factor/enable', audit('two-factor-enable'), authLimit)
    .post('/two-factor/disable', audit('two-factor-disable'), authLimit)
    .post('/two-factor/generate-backup-codes', audit('backup-codes-regenerate'), authLimit)
    .post('/two-factor/get-totp-uri', authLimit)
    .post('/revoke-other-sessions', audit('other-sessions-revoke'), writeLimit)
    .post('/revoke-session', audit('session-revoke'), writeLimit)
    .post('/revoke-sessions', audit('all-sessions-revoke'), writeLimit)
    .post('/reset-password', authLimit)
    .post('/send-verification-email', limit('auth-email', EMAIL_SENDS_PER_MINUTE))
    .post('/sign-in/magic-link', limit('auth-email', EMAIL_SENDS_PER_MINUTE))
    .post('/request-password-reset', limit('auth-email', EMAIL_SENDS_PER_MINUTE))
    .post(
      '/change-email',
      audit('email-change-request'),
      limit('auth-email', EMAIL_SENDS_PER_MINUTE),
    )
    .post(
      '/two-factor/verify-totp',
      audit('second-factor-verify'),
      secondFactorLimit,
      jsonBodyMatching(SecondFactorCodeSchema),
    )
    .post(
      '/two-factor/verify-backup-code',
      audit('second-factor-verify'),
      secondFactorLimit,
      jsonBodyMatching(SecondFactorCodeSchema),
    )
    .post('/two-factor/verify-otp', secondFactorLimit)
    .post('/two-factor/send-otp', secondFactorLimit)
    .all('/admin', closedEndpoint)
    .all('/admin/*', closedEndpoint)
    .on(['GET', 'POST'], '*', (c) => auth.handler(c.req.raw));
}
