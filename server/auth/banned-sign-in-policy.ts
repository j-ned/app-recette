import { isAPIError } from 'better-auth/api';
import type { AuthHookContext } from './auth-hook.js';

// Le callback OAuth redirige déjà ; ces deux navigations GET recevraient sinon un 403 JSON brut.
const LINK_SIGN_IN_PATHS: ReadonlySet<string> = new Set(['/magic-link/verify', '/verify-email']);

const BANNED_SIGN_IN_PAGE = '/connexion?error=BANNED_USER';

/**
 * Le refus du plugin admin (compte banni) ramène un lien suivi sur la page de connexion.
 * Une `Response` et non `throw ctx.redirect` : Better Auth garderait le statut 403 de l'endpoint refusé.
 */
export function redirectBannedLinkSignIn(ctx: AuthHookContext): Response | undefined {
  const { returned } = ctx.context;
  if (!LINK_SIGN_IN_PATHS.has(ctx.path) || !isAPIError(returned)) return undefined;
  if (returned.body?.code !== 'BANNED_USER') return undefined;
  return new Response(null, { status: 302, headers: { location: BANNED_SIGN_IN_PAGE } });
}
