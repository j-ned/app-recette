import { isAPIError } from 'better-auth/api';
import { parseCookies } from 'better-auth/cookies';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { AuthHookContext } from './auth-hook.js';

export const SIGN_UP_PROOF_COOKIE = 'rf.sign_up_browser';

const SIGN_UP_PATH = '/sign-up/email';

/** Au-delà, le lien ouvert dans le navigateur d'inscription ne garde plus le mot de passe. */
const PROOF_MAX_AGE_SECONDS = 7 * 24 * 3600;

const SignUpResponseSchema = z.object({ user: z.object({ id: z.string() }) });

export interface SignUpProofOptions {
  readonly secret: string;
  readonly secure: boolean;
}

/**
 * Lie le navigateur au compte que son inscription a créé. Une inscription en double reçoit un
 * identifiant factice : sa preuve ne vaut pour aucun compte, et rien ne la distingue d'une vraie.
 */
function proofFor(secret: string, userId: string): Buffer {
  return createHmac('sha256', secret).update(`sign-up-browser:${userId}`).digest();
}

/**
 * Le mot de passe d'une inscription n'est pas prouvé par l'ouverture du lien : n'importe qui peut
 * inscrire l'adresse d'autrui. Ce cookie désigne le navigateur qui l'a choisi.
 */
export function rememberSignUpBrowser(ctx: AuthHookContext, options: SignUpProofOptions): void {
  if (ctx.path !== SIGN_UP_PATH || isAPIError(ctx.context.returned)) return;
  const created = SignUpResponseSchema.safeParse(ctx.context.returned);
  if (!created.success) return;
  ctx.setCookie(
    SIGN_UP_PROOF_COOKIE,
    proofFor(options.secret, created.data.user.id).toString('base64url'),
    {
      httpOnly: true,
      secure: options.secure,
      sameSite: 'lax',
      path: '/api/auth',
      maxAge: PROOF_MAX_AGE_SECONDS,
    },
  );
}

export function signedUpInThisBrowser(
  request: Request | undefined,
  userId: string,
  secret: string,
): boolean {
  const presented = parseCookies(request?.headers.get('cookie') ?? '').get(SIGN_UP_PROOF_COOKIE);
  if (presented === undefined) return false;
  const expected = proofFor(secret, userId);
  const received = Buffer.from(presented, 'base64url');
  return received.length === expected.length && timingSafeEqual(received, expected);
}
