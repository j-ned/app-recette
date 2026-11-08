import { APIError, createAuthMiddleware } from 'better-auth/api';
import { deleteSessionCookie } from 'better-auth/cookies';

// Allow-list et non « toute session neuve » : `update-user` ou `change-password` reposent aussi
// une session, celle d'un compte déjà passé par son second facteur, qui ne doit pas être coupée.
const PASSWORDLESS_SIGN_IN_PATHS: ReadonlySet<string> = new Set([
  '/magic-link/verify',
  '/callback/:id',
  '/sign-in/social',
  '/verify-email',
]);

const PASSWORD_SIGN_IN_PAGE = '/connexion?error=second_factor_required';

/** Un compte protégé par la 2FA n'ouvre de session que par mot de passe, où le plugin exige le code. */
export const secondFactorPolicy = createAuthMiddleware(async (ctx) => {
  const opened = ctx.context.newSession;
  if (!PASSWORDLESS_SIGN_IN_PATHS.has(ctx.path) || opened?.user['twoFactorEnabled'] !== true) {
    return;
  }
  deleteSessionCookie(ctx, true);
  await ctx.context.internalAdapter.deleteSession(opened.session.token);
  ctx.context.setNewSession(null);
  if (ctx.path === '/sign-in/social') {
    throw new APIError('FORBIDDEN', {
      code: 'SECOND_FACTOR_REQUIRED',
      message: 'Connectez-vous avec votre email et votre mot de passe.',
    });
  }
  throw ctx.redirect(PASSWORD_SIGN_IN_PAGE);
});
