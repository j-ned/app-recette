// Harnais partagé des specs `server/auth/auth-*.spec.ts` : bases (mémoire, Postgres),
// application d’authentification et parcours réutilisés par plusieurs thèmes.
import { drizzle } from 'drizzle-orm/pglite';
import { assert, expect } from 'vitest';
import { z } from 'zod';
import { GetSessionResponseSchema } from '../../src/app/core/models/session.model.js';
import { createApp } from '../app.js';
import * as schema from '../db/schema.js';
import { createInMemoryFavoriteStore } from '../favorites/favorite-store.js';
import { createInMemoryCommentStore } from '../feedback/comment-store.js';
import { createInMemoryVoteStore } from '../feedback/vote-store.js';
import { createInMemoryGroupStore } from '../groups/group-store.js';
import { createInMemoryMessageStore } from '../messages/message-store.js';
import { createInMemoryRateLimiter, forwardedClientIp, systemClock } from '../rate-limit.js';
import { createInMemoryStore } from '../store.js';
import { CookieJar, setCookies, type SetCookie } from './cookies.js';
import { type GoogleProfile, stubGoogleTokenEndpoint } from './google.js';
import { RecordingEmailSender } from './recording-email-sender.js';
import { RecordingSecurityLog } from './recording-security-log.js';
import { totpCodeFor } from './totp.js';
import { createAuth, type CreateAuthOptions } from '../auth/auth.js';
import { migratedPglite } from './pglite.js';

export type AuthDatabase = CreateAuthOptions['database'];

export interface DatabaseHarness {
  readonly database: AuthDatabase;
  readonly dispose: () => Promise<void>;
}

/** `statements` reçoit chaque instruction SQL émise sur la base, dans l'ordre. */
export async function pgliteHarness({
  statements,
}: { readonly statements?: string[] } = {}): Promise<DatabaseHarness> {
  const client = await migratedPglite();
  const db =
    statements === undefined
      ? drizzle({ client, schema })
      : drizzle({
          client,
          schema,
          logger: {
            logQuery: (query) => {
              statements.push(query);
            },
          },
        });
  return { database: { kind: 'drizzle', db }, dispose: () => client.close() };
}

export const memoryHarness = (): Promise<DatabaseHarness> =>
  Promise.resolve({ database: { kind: 'memory' }, dispose: () => Promise.resolve() });

export const harnesses: Record<string, () => Promise<DatabaseHarness>> = {
  mémoire: memoryHarness,
  'Postgres (Drizzle + migrations)': pgliteHarness,
};

export interface StageConfig {
  readonly stage: CreateAuthOptions['stage'];
  readonly origin: string;
}

export const LOCAL: StageConfig = { stage: 'local', origin: 'http://localhost:4200' };

export const PRODUCTION: StageConfig = { stage: 'production', origin: 'https://recette.example' };

export const SECRET = 'test-secret-9f8e7d6c5b4a39281706f5e4d3c2b1a0';

export type AuthExtras = Partial<Pick<CreateAuthOptions, 'emailSender' | 'google'>>;

export function buildAuthApp(
  database: AuthDatabase,
  config: StageConfig = LOCAL,
  extras: AuthExtras = {},
) {
  const emails = new RecordingEmailSender();
  const rateLimiter = createInMemoryRateLimiter();
  const auth = createAuth({
    database,
    secret: SECRET,
    baseURL: config.origin,
    trustedOrigins: [config.origin],
    stage: config.stage,
    emailSender: emails,
    rateLimiter,
    clock: systemClock,
    ...extras,
  });
  const store = createInMemoryStore();
  const groups = createInMemoryGroupStore();
  const app = createApp({
    store,
    favorites: createInMemoryFavoriteStore(store),
    votes: createInMemoryVoteStore(store),
    comments: createInMemoryCommentStore(store),
    groups,
    messages: createInMemoryMessageStore(groups),
    importRecipe: () => Promise.reject(new Error('import hors sujet')),
    allowedOrigins: [config.origin],
    rateLimiter,
    clock: systemClock,
    clientIp: forwardedClientIp,
    securityLog: new RecordingSecurityLog(),
    ready: () => Promise.resolve(),
    auth,
  });
  return { app, auth, emails, origin: config.origin };
}

export type AuthApp = ReturnType<typeof buildAuthApp>;

export const ana = { name: 'Ana', email: 'ana@famille.example', password: 'correct-horse-battery' };

export const postJson = (app: AuthApp['app'], path: string, body: unknown, headers = {}) =>
  app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

export const signUp = (app: AuthApp['app'], body: unknown = { ...ana, callbackURL: '/' }) =>
  postJson(app, '/api/auth/sign-up/email', body);

export const signIn = (app: AuthApp['app'], password: string) =>
  postJson(app, '/api/auth/sign-in/email', { email: ana.email, password });

export function verificationLink(emails: RecordingEmailSender): URL {
  const [email] = emails.sent;
  assert(email, 'aucun email envoyé');
  const match = /https?:\/\/\S+\/api\/auth\/verify-email\?\S+/.exec(email.text);
  assert(match, 'aucun lien de vérification dans le texte de l’email');
  return new URL(match[0]);
}

export function sessionCookie(response: Response): SetCookie | undefined {
  return setCookies(response).find((cookie) => cookie.name.endsWith('.session_token'));
}

/** Un champ `token` absent ou nul : seul le cookie HttpOnly porte le jeton. */
export function tokenField(body: unknown): unknown {
  assert(typeof body === 'object' && body !== null, 'objet attendu');
  return 'token' in body ? body.token : null;
}

export function objectKeys(value: unknown): readonly string[] {
  assert(typeof value === 'object' && value !== null, 'objet attendu');
  return Object.keys(value).sort();
}

/** La valeur du cookie est `<jeton>.<signature>` encodée : seul le jeton ouvre la session. */
export function sessionTokenOf(cookie: SetCookie | undefined): string {
  assert(cookie, 'aucun cookie de session posé');
  const [token = ''] = decodeURIComponent(cookie.value).split('.');
  assert(token.length > 0, 'jeton de session vide');
  return token;
}

export async function signUpAndOpenSession(authApp: AuthApp) {
  const jar = new CookieJar();
  await signUpIn(authApp.app, jar);
  const res = await openLinkIn(authApp.app, verificationLink(authApp.emails), jar);
  return { jar, token: sessionTokenOf(sessionCookie(res)) };
}

export async function signUpAndVerify(authApp: AuthApp): Promise<CookieJar> {
  const jar = new CookieJar();
  await signUpIn(authApp.app, jar);
  await openLinkIn(authApp.app, verificationLink(authApp.emails), jar);
  return jar;
}

// La règle de nom doit juger la valeur brute : Better Auth stocke le corps tel qu'envoyé.
export const edgeControlNames = [
  ['terminé par un saut de ligne', 'Ana\n'],
  ['terminé par une tabulation', 'Ana\t'],
  ['commençant par un saut de ligne', '\nAna'],
] as const;

export const requestMagicLink = (
  app: AuthApp['app'],
  body: unknown = { email: ana.email, callbackURL: '/' },
) => postJson(app, '/api/auth/sign-in/magic-link', body);

/** Dernier lien reçu par l’adresse dont le chemin commence par `pathPrefix`. */
export function linkSentTo(emails: RecordingEmailSender, to: string, pathPrefix: string): URL {
  const links = emails.sent
    .filter((email) => email.to === to)
    .flatMap((email) => email.text.match(/https?:\/\/\S+/g) ?? [])
    .map((raw) => new URL(raw))
    .filter((url) => url.pathname.startsWith(pathPrefix));
  const link = links.at(-1);
  assert(link, `aucun lien ${pathPrefix} envoyé à ${to}`);
  return link;
}

export const magicLinkOf = (emails: RecordingEmailSender) =>
  linkSentTo(emails, ana.email, '/api/auth/magic-link/verify');

export const openLink = (app: AuthApp['app'], link: URL) =>
  app.request(link.pathname + link.search);

/** Ouvre le lien dans le navigateur `jar`, qui garde les cookies reçus en retour. */
export async function openLinkIn(app: AuthApp['app'], link: URL, jar: CookieJar) {
  const res = await app.request(link.pathname + link.search, { headers: { cookie: jar.header() } });
  jar.store(res);
  return res;
}

/** Inscription suivie comme le fait un navigateur : il garde la preuve qui conserve le mot de passe. */
export async function signUpIn(app: AuthApp['app'], jar: CookieJar, body?: unknown) {
  const res = await signUp(app, body);
  jar.store(res);
  return res;
}

export async function sessionEmail(
  app: AuthApp['app'],
  cookie: string,
): Promise<string | undefined> {
  const res = await app.request('/api/auth/get-session', { headers: { cookie } });
  return GetSessionResponseSchema.parse(await res.json())?.user.email;
}

export function authorizationUrlOf(body: unknown): URL {
  assert(typeof body === 'object' && body !== null && 'url' in body, 'aucune url renvoyée');
  assert(typeof body.url === 'string', 'url non textuelle');
  return new URL(body.url);
}

export const updateUser = (authApp: AuthApp, jar: CookieJar, body: unknown, headers = {}) =>
  postJson(authApp.app, '/api/auth/update-user', body, {
    cookie: jar.header(),
    origin: authApp.origin,
    ...headers,
  });

export async function sessionUser(authApp: AuthApp, jar: CookieJar) {
  const res = await authApp.app.request('/api/auth/get-session', {
    headers: { cookie: jar.header() },
  });
  const session = GetSessionResponseSchema.parse(await res.json());
  assert(session, 'session attendue');
  return session.user;
}

export const NEW_PASSWORD = 'nouveau-mot-de-passe-solide';

export const changePassword = (authApp: AuthApp, jar: CookieJar, body: unknown) =>
  postJson(authApp.app, '/api/auth/change-password', body, {
    cookie: jar.header(),
    origin: authApp.origin,
  });

export async function openSessionByMagicLink(authApp: AuthApp): Promise<CookieJar> {
  await requestMagicLink(authApp.app);
  const jar = new CookieJar();
  jar.store(await openLink(authApp.app, magicLinkOf(authApp.emails)));
  assert(jar.header() !== '', 'aucune session ouverte par le lien magique');
  return jar;
}

export const MY_SESSIONS = '/api/me/sessions';

// Strict : un jeton, une adresse IP ou tout autre champ de Better Auth qui fuirait fait échouer la lecture.
export const DeviceSessionsBodySchema = z.array(
  z.strictObject({
    id: z.string().min(1),
    current: z.boolean(),
    userAgent: z.string().min(1).nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    expiresAt: z.iso.datetime(),
  }),
);

export const listMySessions = (authApp: AuthApp, jar: CookieJar) =>
  authApp.app.request(MY_SESSIONS, { headers: { cookie: jar.header() } });

export async function mySessions(authApp: AuthApp, jar: CookieJar) {
  const res = await listMySessions(authApp, jar);
  expect(res.status).toBe(200);
  return DeviceSessionsBodySchema.parse(await res.json());
}

export const SECURITY_PAGE = '/compte/securite';

export const bob = {
  name: 'Bob',
  email: 'bob@famille.example',
  password: 'cheval-batterie-agrafe',
};

export const ANA_GOOGLE = { sub: '109876543210', email: ana.email };

export const LinkedAccountsBodySchema = z.array(
  z.object({ id: z.string().min(1), providerId: z.string().min(1) }),
);

export async function signUpAndVerifyAs(authApp: AuthApp, user: typeof bob): Promise<CookieJar> {
  const jar = new CookieJar();
  await signUpIn(authApp.app, jar, { ...user, callbackURL: '/' });
  const res = await openLinkIn(
    authApp.app,
    linkSentTo(authApp.emails, user.email, '/api/auth/verify-email'),
    jar,
  );
  assert(sessionCookie(res), `aucune session ouverte pour ${user.email}`);
  return jar;
}

export async function linkedAccountsOf(authApp: AuthApp, jar: CookieJar) {
  const res = await authApp.app.request('/api/auth/list-accounts', {
    headers: { cookie: jar.header() },
  });
  expect(res.status).toBe(200);
  return LinkedAccountsBodySchema.parse(await res.json());
}

export const providersOf = async (authApp: AuthApp, jar: CookieJar) =>
  (await linkedAccountsOf(authApp, jar)).map((account) => account.providerId).sort();

export async function accountIdOf(authApp: AuthApp, jar: CookieJar, providerId: string) {
  const match = (await linkedAccountsOf(authApp, jar)).find((a) => a.providerId === providerId);
  assert(match, `aucune ligne ${providerId}`);
  return match.id;
}

export const requestGoogleLink = (
  authApp: AuthApp,
  jar: CookieJar,
  headers: Record<string, string> = {},
) =>
  postJson(
    authApp.app,
    '/api/auth/link-social',
    {
      provider: 'google',
      callbackURL: SECURITY_PAGE,
      errorCallbackURL: SECURITY_PAGE,
      disableRedirect: true,
    },
    { cookie: jar.header(), origin: authApp.origin, ...headers },
  );

/** Parcours complet : demande de liaison, puis retour de Google sur le callback avec un code. */
export async function linkGoogle(authApp: AuthApp, jar: CookieJar, profile: GoogleProfile) {
  const fetchSpy = stubGoogleTokenEndpoint(profile);
  try {
    const res = await requestGoogleLink(authApp, jar);
    assert(res.status === 200, `liaison refusée (${String(res.status)})`);
    jar.store(res);
    const state = authorizationUrlOf(await res.json()).searchParams.get('state');
    assert(state, 'aucun state dans l’URL d’autorisation');
    return await authApp.app.request(
      `/api/auth/callback/google?code=code-factice&state=${encodeURIComponent(state)}`,
      { headers: { cookie: jar.header() } },
    );
  } finally {
    fetchSpy.mockRestore();
  }
}

export const unlinkAccount = (authApp: AuthApp, jar: CookieJar, accountId: string, headers = {}) =>
  postJson(
    authApp.app,
    '/api/auth/unlink-account',
    { accountId },
    { cookie: jar.header(), origin: authApp.origin, ...headers },
  );

export const redirectedTo = (res: Response, origin: string): string => {
  const location = res.headers.get('location');
  assert(location, 'aucune redirection');
  const url = new URL(location, origin);
  return url.pathname + url.search;
};

export const TWO_FACTOR_NOW = Date.UTC(2026, 10, 8, 12, 0, 0);

export const TwoFactorEnableBodySchema = z.object({
  totpURI: z.string().startsWith('otpauth://totp/'),
  backupCodes: z.array(z.string().min(1)).min(1),
});

export interface SecondFactor {
  readonly totpURI: string;
  readonly backupCodes: readonly string[];
}

export const fromBrowser = (authApp: AuthApp, jar: CookieJar, ip?: string) => ({
  cookie: jar.header(),
  origin: authApp.origin,
  ...(ip === undefined ? {} : { 'x-forwarded-for': ip }),
});

/** Activation par l’API, comme depuis l’espace personnel : mot de passe, puis premier code. */
export async function enableTwoFactor(authApp: AuthApp, jar: CookieJar): Promise<SecondFactor> {
  const enable = await postJson(
    authApp.app,
    '/api/auth/two-factor/enable',
    { password: ana.password },
    fromBrowser(authApp, jar),
  );
  assert(enable.status === 200, `activation de la 2FA refusée (${String(enable.status)})`);
  jar.store(enable);
  const secondFactor = TwoFactorEnableBodySchema.parse(await enable.json());
  const confirm = await postJson(
    authApp.app,
    '/api/auth/two-factor/verify-totp',
    { code: totpCodeFor(secondFactor.totpURI) },
    fromBrowser(authApp, jar),
  );
  assert(confirm.status === 200, `confirmation de la 2FA refusée (${String(confirm.status)})`);
  jar.store(confirm);
  return secondFactor;
}

export interface Challenge {
  readonly res: Response;
  readonly jar: CookieJar;
}

/** Connexion par mot de passe depuis un navigateur neuf : le défi vit dans son cookie. */
export async function signInWithPassword(authApp: AuthApp, ip?: string): Promise<Challenge> {
  const res = await postJson(
    authApp.app,
    '/api/auth/sign-in/email',
    { email: ana.email, password: ana.password },
    ip === undefined ? {} : { 'x-forwarded-for': ip },
  );
  const jar = new CookieJar();
  jar.store(res);
  return { res, jar };
}

export const verifySecondFactor = (
  authApp: AuthApp,
  kind: 'totp' | 'backup-code',
  { jar }: Challenge,
  code: string,
  ip?: string,
) =>
  postJson(
    authApp.app,
    `/api/auth/two-factor/verify-${kind}`,
    { code },
    fromBrowser(authApp, jar, ip),
  );

/** Un code à 6 chiffres qui n’est valide ni maintenant ni dans les périodes voisines. */
export function wrongTotpOf(totpURI: string): string {
  const valid = new Set([-1, 0, 1].map((step) => totpCodeFor(totpURI, Date.now() + step * 30_000)));
  const wrong = ['000000', '111111', '222222', '333333'].find((code) => !valid.has(code));
  assert(wrong, 'aucun code faux disponible');
  return wrong;
}
