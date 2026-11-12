import { APIError } from 'better-auth/api';
import { deleteSessionCookie } from 'better-auth/cookies';
import { z } from 'zod';
import type { AuthHookContext } from './auth-hook.js';
import { noteRefusedUser } from './refusal-scope.js';

// Allow-list et non « toute session neuve » : `update-user` ou `change-password` reposent aussi
// une session, celle d'un compte déjà passé par son second facteur, qui ne doit pas être coupée.
const PASSWORDLESS_SIGN_IN_PATHS: ReadonlySet<string> = new Set([
  '/magic-link/verify',
  '/callback/:id',
  '/sign-in/social',
  '/verify-email',
]);

const PASSWORD_SIGN_IN_PAGE = '/connexion?error=second_factor_required';

const SECOND_FACTOR_REQUIRED = 'SECOND_FACTOR_REQUIRED';

const RefusalCodeSchema = z.object({ code: z.literal(SECOND_FACTOR_REQUIRED) });

/** Le refus de la politique se distingue d'un autre renvoi (lien expiré…) par sa cible ou son code. */
export async function isSecondFactorRefusal(res: Response): Promise<boolean> {
  if (res.status === 302) {
    const location = new URL(res.headers.get('location') ?? '', 'http://localhost');
    return location.pathname + location.search === PASSWORD_SIGN_IN_PAGE;
  }
  if (res.status !== 403) return false;
  const body: unknown = await res
    .clone()
    .json()
    .catch(() => undefined); // guardrail-allow: un 403 sans corps JSON n'est pas un refus de la politique
  return RefusalCodeSchema.safeParse(body).success;
}

/** Un compte protégé par la 2FA n'ouvre de session que par mot de passe, où le plugin exige le code. */
export async function refusePasswordlessSecondFactor(ctx: AuthHookContext): Promise<void> {
  const opened = ctx.context.newSession;
  if (!PASSWORDLESS_SIGN_IN_PATHS.has(ctx.path) || opened?.user['twoFactorEnabled'] !== true) {
    return;
  }
  deleteSessionCookie(ctx, true);
  await ctx.context.internalAdapter.deleteSession(opened.session.token);
  ctx.context.setNewSession(null);
  noteRefusedUser(opened.user.id);
  if (ctx.path === '/sign-in/social') {
    throw new APIError('FORBIDDEN', {
      code: SECOND_FACTOR_REQUIRED,
      message: 'Connectez-vous avec votre email et votre mot de passe.',
    });
  }
  throw ctx.redirect(PASSWORD_SIGN_IN_PAGE);
}
