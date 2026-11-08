import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterEach, assert, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { z } from 'zod';
import { GetSessionResponseSchema } from '../../src/app/core/models/session.model.js';
import { createApp } from '../app.js';
import * as schema from '../db/schema.js';
import { createInMemoryFavoriteStore } from '../favorites/favorite-store.js';
import { createInMemoryRateLimiter, forwardedClientIp, systemClock } from '../rate-limit.js';
import { createInMemoryStore } from '../store.js';
import { CookieJar, setCookies, type SetCookie } from '../testing/cookies.js';
import {
  GOOGLE,
  type GoogleProfile,
  signedGoogleIdToken,
  stubGoogleCertsEndpoint,
  stubGoogleTokenEndpoint,
} from '../testing/google.js';
import { RecordingEmailSender } from '../testing/recording-email-sender.js';
import { RecordingSecurityLog } from '../testing/recording-security-log.js';
import { totpCodeFor } from '../testing/totp.js';
import { createAuth, type CreateAuthOptions } from './auth.js';
import { createResendEmailSender } from './email.js';

type AuthDatabase = CreateAuthOptions['database'];

interface DatabaseHarness {
  readonly database: AuthDatabase;
  readonly dispose: () => Promise<void>;
}

async function pgliteHarness(): Promise<DatabaseHarness> {
  const client = new PGlite();
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: 'server/db/migrations' });
  return { database: { kind: 'drizzle', db }, dispose: () => client.close() };
}

const memoryHarness = (): Promise<DatabaseHarness> =>
  Promise.resolve({ database: { kind: 'memory' }, dispose: () => Promise.resolve() });

const harnesses: Record<string, () => Promise<DatabaseHarness>> = {
  mémoire: memoryHarness,
  'Postgres (Drizzle + migrations)': pgliteHarness,
};

interface StageConfig {
  readonly stage: CreateAuthOptions['stage'];
  readonly origin: string;
}

const LOCAL: StageConfig = { stage: 'local', origin: 'http://localhost:4200' };
const PRODUCTION: StageConfig = { stage: 'production', origin: 'https://recette.example' };

const SECRET = 'test-secret-9f8e7d6c5b4a39281706f5e4d3c2b1a0';

type AuthExtras = Partial<Pick<CreateAuthOptions, 'emailSender' | 'google'>>;

function buildAuthApp(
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
  const app = createApp({
    store,
    favorites: createInMemoryFavoriteStore(store),
    importRecipe: () => Promise.reject(new Error('import hors sujet')),
    allowedOrigins: [config.origin],
    rateLimiter,
    clock: systemClock,
    clientIp: forwardedClientIp,
    securityLog: new RecordingSecurityLog(),
    auth,
  });
  return { app, auth, emails, origin: config.origin };
}

type AuthApp = ReturnType<typeof buildAuthApp>;

const ana = { name: 'Ana', email: 'ana@famille.example', password: 'correct-horse-battery' };

const postJson = (app: AuthApp['app'], path: string, body: unknown, headers = {}) =>
  app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

const signUp = (app: AuthApp['app'], body: unknown = { ...ana, callbackURL: '/' }) =>
  postJson(app, '/api/auth/sign-up/email', body);

const signIn = (app: AuthApp['app'], password: string) =>
  postJson(app, '/api/auth/sign-in/email', { email: ana.email, password });

function verificationLink(emails: RecordingEmailSender): URL {
  const [email] = emails.sent;
  assert(email, 'aucun email envoyé');
  const match = /https?:\/\/\S+\/api\/auth\/verify-email\?\S+/.exec(email.text);
  assert(match, 'aucun lien de vérification dans le texte de l’email');
  return new URL(match[0]);
}

function sessionCookie(response: Response): SetCookie | undefined {
  return setCookies(response).find((cookie) => cookie.name.endsWith('.session_token'));
}

/** Un champ `token` absent ou nul : seul le cookie HttpOnly porte le jeton. */
function tokenField(body: unknown): unknown {
  assert(typeof body === 'object' && body !== null, 'objet attendu');
  return 'token' in body ? body.token : null;
}

function objectKeys(value: unknown): readonly string[] {
  assert(typeof value === 'object' && value !== null, 'objet attendu');
  return Object.keys(value).sort();
}

/** La valeur du cookie est `<jeton>.<signature>` encodée : seul le jeton ouvre la session. */
function sessionTokenOf(cookie: SetCookie | undefined): string {
  assert(cookie, 'aucun cookie de session posé');
  const [token = ''] = decodeURIComponent(cookie.value).split('.');
  assert(token.length > 0, 'jeton de session vide');
  return token;
}

async function signUpAndOpenSession(authApp: AuthApp) {
  await signUp(authApp.app);
  const link = verificationLink(authApp.emails);
  const res = await authApp.app.request(link.pathname + link.search);
  const jar = new CookieJar();
  jar.store(res);
  return { jar, token: sessionTokenOf(sessionCookie(res)) };
}

async function signUpAndVerify(authApp: AuthApp): Promise<CookieJar> {
  await signUp(authApp.app);
  const link = verificationLink(authApp.emails);
  const jar = new CookieJar();
  jar.store(await authApp.app.request(link.pathname + link.search));
  return jar;
}

// La règle de nom doit juger la valeur brute : Better Auth stocke le corps tel qu'envoyé.
const edgeControlNames = [
  ['terminé par un saut de ligne', 'Ana\n'],
  ['terminé par une tabulation', 'Ana\t'],
  ['commençant par un saut de ligne', '\nAna'],
] as const;

describe('Nom saisi à l’inscription (contenu d’email contrôlé par un tiers)', () => {
  const phishingNames = [
    ['une URL', 'Votre compte est suspendu, allez sur https://evil.example'],
    ['un domaine nu', 'Réactivez-le sur www.evil.example'],
    ['un saut de ligne', 'Ana\n\nVotre compte est suspendu'],
    ['un nom de plus de 60 caractères', 'A'.repeat(61)],
    ['un nom vide', '   '],
  ] as const;

  it.each(phishingNames)(
    'refuse 400 un nom contenant %s, sans envoyer d’email',
    async (_cas, name) => {
      const { app, emails } = buildAuthApp({ kind: 'memory' });

      const res = await signUp(app, { ...ana, name, callbackURL: '/' });

      expect(res.status).toBe(400);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
      expect(await res.json()).toMatchObject({ status: 400, errors: [{ path: 'name' }] });
      expect(emails.sent).toEqual([]);
    },
  );

  it.each(edgeControlNames)(
    'refuse un nom %s à l’inscription : 400 problem+json, sans envoyer d’email',
    async (_cas, name) => {
      const { app, emails } = buildAuthApp({ kind: 'memory' });

      const res = await signUp(app, { ...ana, name, callbackURL: '/' });

      expect(res.status).toBe(400);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
      expect(await res.json()).toMatchObject({
        status: 400,
        errors: [{ path: 'name', message: 'Le nom ne peut pas contenir de saut de ligne.' }],
      });
      expect(emails.sent).toEqual([]);
    },
  );

  it('refuse 415 une inscription envoyée en formulaire, sans créer de compte ni envoyer d’email', async () => {
    const { app, emails, origin } = buildAuthApp({ kind: 'memory' });
    const form = new URLSearchParams({
      name: 'Alerte https://evil.example\nCliquez',
      email: ana.email,
      password: ana.password,
      callbackURL: '/',
    });

    const res = await app.request('/api/auth/sign-up/email', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', origin },
      body: form.toString(),
    });

    expect(res.status).toBe(415);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(emails.sent).toEqual([]);
    expect((await signIn(app, ana.password)).status).toBe(401);
  });

  it('refuse 400 une inscription au corps JSON illisible, sans envoyer d’email', async () => {
    const { app, emails } = buildAuthApp({ kind: 'memory' });

    const res = await app.request('/api/auth/sign-up/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"name": "Ana", ',
    });

    expect(res.status).toBe(400);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(emails.sent).toEqual([]);
  });

  it('n’insère jamais le nom saisi dans l’email de vérification', async () => {
    const { app, emails } = buildAuthApp({ kind: 'memory' });

    const res = await signUp(app, { ...ana, name: 'Ana Dupont-Lefèvre', callbackURL: '/' });

    expect(res.status).toBe(200);
    const [email] = emails.sent;
    assert(email, 'un email de vérification doit partir');
    expect(email.text).not.toContain('Dupont');
    expect(email.html).not.toContain('Dupont');
  });

  it('n’insère jamais le nom du compte dans l’email de réinitialisation', async () => {
    const authApp = buildAuthApp({ kind: 'memory' });
    await signUp(authApp.app, { ...ana, name: 'Ana Dupont-Lefèvre', callbackURL: '/' });

    await postJson(authApp.app, '/api/auth/request-password-reset', {
      email: ana.email,
      redirectTo: '/reinitialiser-mot-de-passe',
    });

    const reset = authApp.emails.sent.at(-1);
    assert(reset, 'un email de réinitialisation doit partir');
    expect(reset.subject).toContain('mot de passe');
    expect(reset.text).not.toContain('Dupont');
    expect(reset.html).not.toContain('Dupont');
  });
});

describe.each(Object.entries(harnesses))('Inscription et session — %s', (_name, makeHarness) => {
  let harness: DatabaseHarness;
  let authApp: AuthApp;

  beforeEach(async () => {
    harness = await makeHarness();
    authApp = buildAuthApp(harness.database);
  });

  afterEach(async () => {
    await harness.dispose();
  });

  it('inscrit un visiteur sans ouvrir de session et lui envoie un lien de vérification', async () => {
    const res = await signUp(authApp.app);

    expect(res.status).toBe(200);
    const body: unknown = await res.json();
    expect(body).toMatchObject({ user: { email: ana.email, emailVerified: false } });
    expect(tokenField(body)).toBeNull();
    expect(sessionCookie(res)).toBeUndefined();
    expect(authApp.emails.sent.map((email) => email.to)).toEqual([ana.email]);
  });

  it('pointe le lien de vérification sur l’origine publique du front, retour vers /', async () => {
    await signUp(authApp.app);

    const link = verificationLink(authApp.emails);

    expect(link.origin).toBe(LOCAL.origin);
    expect(link.pathname).toBe('/api/auth/verify-email');
    expect(link.searchParams.get('callbackURL')).toBe('/');
  });

  it('répond comme à une inscription neuve quand l’email est déjà inscrit', async () => {
    const first = await signUp(authApp.app);

    const duplicate = await signUp(authApp.app, {
      name: 'Usurpateur',
      email: ana.email,
      password: 'un-autre-mot-de-passe',
      callbackURL: '/',
    });

    expect(duplicate.status).toBe(first.status);
    const body: unknown = await duplicate.json();
    expect(body).toMatchObject({ user: { email: ana.email, emailVerified: false } });
    expect(tokenField(body)).toBeNull();
    expect(objectKeys(body)).toEqual(objectKeys(await first.json()));
    expect(sessionCookie(duplicate)).toBeUndefined();
  });

  it('ne remplace pas le mot de passe du compte existant lors d’une inscription en double', async () => {
    await signUp(authApp.app);
    await signUp(authApp.app, {
      name: 'Usurpateur',
      email: ana.email,
      password: 'un-autre-mot-de-passe',
    });
    const link = verificationLink(authApp.emails);
    await authApp.app.request(link.pathname + link.search);

    const intruder = await signIn(authApp.app, 'un-autre-mot-de-passe');
    const owner = await signIn(authApp.app, ana.password);

    expect(intruder.status).toBe(401);
    expect(sessionCookie(intruder)).toBeUndefined();
    expect(owner.status).toBe(200);
    expect(sessionCookie(owner)?.value).toMatch(/\S/);
  });

  it('refuse 400 un mot de passe de moins de 12 caractères, sans envoyer d’email', async () => {
    const res = await signUp(authApp.app, { ...ana, password: 'onze-chars!' });

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'PASSWORD_TOO_SHORT' });
    expect(authApp.emails.sent).toEqual([]);
  });

  it('refuse 403 EMAIL_NOT_VERIFIED la connexion avant vérification, sans cookie', async () => {
    await signUp(authApp.app);

    const res = await signIn(authApp.app, ana.password);

    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'EMAIL_NOT_VERIFIED' });
    expect(sessionCookie(res)).toBeUndefined();
  });

  it('ouvre une session par le lien de vérification : 302 vers / et cookie HttpOnly SameSite=Lax', async () => {
    await signUp(authApp.app);
    const link = verificationLink(authApp.emails);

    const res = await authApp.app.request(link.pathname + link.search);

    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/');
    const cookie = sessionCookie(res);
    assert(cookie, 'aucun cookie de session posé');
    expect(cookie.name).toBe('rf.session_token');
    expect(cookie.value).not.toBe('');
    expect(cookie.attributes).toContain('httponly');
    expect(cookie.attributes).toContain('samesite=lax');
    expect(cookie.attributes).toContain('path=/');
    expect(cookie.attributes).not.toContain('secure');
  });

  it('renvoie avec le cookie une session conforme au schéma partagé avec le front', async () => {
    const jar = await signUpAndVerify(authApp);

    const res = await authApp.app.request('/api/auth/get-session', {
      headers: { cookie: jar.header() },
    });

    expect(res.status).toBe(200);
    const session = GetSessionResponseSchema.parse(await res.json());
    assert(session, 'session attendue');
    expect(session.user).toMatchObject({ name: ana.name, email: ana.email, emailVerified: true });
  });

  it('n’expose pas le jeton de session dans le corps de get-session', async () => {
    const { jar, token } = await signUpAndOpenSession(authApp);

    const res = await authApp.app.request('/api/auth/get-session', {
      headers: { cookie: jar.header() },
    });

    const raw = await res.text();
    expect(raw).not.toContain(token);
    const body: unknown = JSON.parse(raw);
    expect(body).not.toHaveProperty('session.token');
    expect(GetSessionResponseSchema.parse(body)?.user.email).toBe(ana.email);
  });

  it('n’expose pas le jeton de session dans le corps de la connexion par mot de passe', async () => {
    await signUpAndVerify(authApp);

    const res = await signIn(authApp.app, ana.password);

    expect(res.status).toBe(200);
    const token = sessionTokenOf(sessionCookie(res));
    const raw = await res.text();
    expect(raw).not.toContain(token);
    expect(tokenField(JSON.parse(raw))).toBeNull();
  });

  it('n’expose aucun jeton de session dans la liste des sessions de l’utilisateur', async () => {
    const { jar, token } = await signUpAndOpenSession(authApp);

    const res = await authApp.app.request('/api/auth/list-sessions', {
      headers: { cookie: jar.header() },
    });

    expect(res.status).toBe(200);
    const raw = await res.text();
    expect(raw).not.toContain(token);
    const sessions: unknown = JSON.parse(raw);
    assert(Array.isArray(sessions));
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).not.toHaveProperty('token');
  });

  it('renvoie null à get-session sans cookie', async () => {
    const res = await authApp.app.request('/api/auth/get-session');

    expect(res.status).toBe(200);
    expect(await res.json()).toBeNull();
  });

  it('ferme la session à la déconnexion : get-session renvoie ensuite null', async () => {
    const jar = await signUpAndVerify(authApp);
    const sessionCookieHeader = jar.header();

    const res = await postJson(
      authApp.app,
      '/api/auth/sign-out',
      {},
      { cookie: jar.header(), origin: authApp.origin },
    );
    jar.store(res);

    expect(res.status).toBe(200);
    const afterWithJar = await authApp.app.request('/api/auth/get-session', {
      headers: { cookie: jar.header() },
    });
    const afterWithStolenCookie = await authApp.app.request('/api/auth/get-session', {
      headers: { cookie: sessionCookieHeader },
    });
    expect(await afterWithJar.json()).toBeNull();
    expect(await afterWithStolenCookie.json()).toBeNull();
  });

  it('refuse 403 INVALID_ORIGIN une déconnexion avec cookie venue d’une origine étrangère', async () => {
    const jar = await signUpAndVerify(authApp);

    const res = await postJson(
      authApp.app,
      '/api/auth/sign-out',
      {},
      { cookie: jar.header(), origin: 'https://evil.example' },
    );

    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'INVALID_ORIGIN' });
    const still = await authApp.app.request('/api/auth/get-session', {
      headers: { cookie: jar.header() },
    });
    expect(GetSessionResponseSchema.parse(await still.json())?.user.email).toBe(ana.email);
  });

  it('identifie le lecteur à partir du cookie de session', async () => {
    const jar = await signUpAndVerify(authApp);
    const res = await authApp.app.request('/api/auth/get-session', {
      headers: { cookie: jar.header() },
    });
    const session = GetSessionResponseSchema.parse(await res.json());
    assert(session);

    const viewer = await authApp.auth.getViewer(new Headers({ cookie: jar.header() }));

    expect(viewer).toEqual({ kind: 'user', id: session.user.id });
  });

  it('identifie un lecteur anonyme sans cookie ou avec un cookie inconnu', async () => {
    const withoutCookie = await authApp.auth.getViewer(new Headers());
    const withForgedCookie = await authApp.auth.getViewer(
      new Headers({ cookie: 'rf.session_token=forge.signature' }),
    );

    expect(withoutCookie).toEqual({ kind: 'anonymous' });
    expect(withForgedCookie).toEqual({ kind: 'anonymous' });
  });
});

describe('Inscription en double — Postgres (adaptateur de production)', () => {
  let harness: DatabaseHarness;

  beforeEach(async () => {
    harness = await pgliteHarness();
  });

  afterEach(async () => {
    await harness.dispose();
  });

  it('renvoie un utilisateur de même forme que pour une inscription neuve', async () => {
    const { app } = buildAuthApp(harness.database);
    const first: unknown = await (await signUp(app)).json();

    const duplicate: unknown = await (await signUp(app)).json();

    const user = (body: unknown): unknown => {
      assert(typeof body === 'object' && body !== null && 'user' in body);
      return body.user;
    };
    expect(objectKeys(user(duplicate))).toEqual(objectKeys(user(first)));
  });
});

describe('Cookie de session en production', () => {
  it('pose un cookie Secure préfixé __Secure-', async () => {
    const harness = await memoryHarness();
    const authApp = buildAuthApp(harness.database, PRODUCTION);
    await signUp(authApp.app);
    const link = verificationLink(authApp.emails);

    const res = await authApp.app.request(link.pathname + link.search);

    const cookie = sessionCookie(res);
    assert(cookie, 'aucun cookie de session posé');
    expect(cookie.name).toBe('__Secure-rf.session_token');
    expect(cookie.attributes).toContain('secure');
    expect(cookie.attributes).toContain('httponly');
    expect(cookie.attributes).toContain('samesite=lax');
    expect(link.origin).toBe(PRODUCTION.origin);
  });
});

describe('Schéma de session partagé avec le front', () => {
  it('ne transmet pas de jeton au front même si la réponse en contient un', async () => {
    const harness = await memoryHarness();
    const authApp = buildAuthApp(harness.database);
    const { jar } = await signUpAndOpenSession(authApp);
    const res = await authApp.app.request('/api/auth/get-session', {
      headers: { cookie: jar.header() },
    });
    const body: unknown = await res.json();
    assert(typeof body === 'object' && body !== null && 'session' in body);
    assert(typeof body.session === 'object' && body.session !== null);
    const withToken = { ...body, session: { ...body.session, token: 'jeton-fuite' } };

    const parsed = GetSessionResponseSchema.parse(withToken);

    expect(parsed?.user.email).toBe(ana.email);
    expect(parsed).not.toHaveProperty('session.token');
    expect(JSON.stringify(parsed)).not.toContain('jeton-fuite');
  });
});

const requestMagicLink = (
  app: AuthApp['app'],
  body: unknown = { email: ana.email, callbackURL: '/' },
) => postJson(app, '/api/auth/sign-in/magic-link', body);

const requestPasswordReset = (app: AuthApp['app'], email: string = ana.email) =>
  postJson(app, '/api/auth/request-password-reset', {
    email,
    redirectTo: '/reinitialiser-mot-de-passe',
  });

const resetPassword = (app: AuthApp['app'], token: string, newPassword: string) =>
  postJson(app, '/api/auth/reset-password', { token, newPassword });

/** Dernier lien reçu par l’adresse dont le chemin commence par `pathPrefix`. */
function linkSentTo(emails: RecordingEmailSender, to: string, pathPrefix: string): URL {
  const links = emails.sent
    .filter((email) => email.to === to)
    .flatMap((email) => email.text.match(/https?:\/\/\S+/g) ?? [])
    .map((raw) => new URL(raw))
    .filter((url) => url.pathname.startsWith(pathPrefix));
  const link = links.at(-1);
  assert(link, `aucun lien ${pathPrefix} envoyé à ${to}`);
  return link;
}

const magicLinkOf = (emails: RecordingEmailSender) =>
  linkSentTo(emails, ana.email, '/api/auth/magic-link/verify');

const openLink = (app: AuthApp['app'], link: URL) => app.request(link.pathname + link.search);

async function sessionEmail(app: AuthApp['app'], cookie: string): Promise<string | undefined> {
  const res = await app.request('/api/auth/get-session', { headers: { cookie } });
  return GetSessionResponseSchema.parse(await res.json())?.user.email;
}

/** Le lien de réinitialisation redirige vers l’écran du front, jeton en query. */
async function resetTokenFrom(authApp: AuthApp): Promise<string> {
  const res = await openLink(
    authApp.app,
    linkSentTo(authApp.emails, ana.email, '/api/auth/reset-password/'),
  );
  const location = res.headers.get('location');
  assert(location, 'aucune redirection depuis le lien de réinitialisation');
  const token = new URL(location, authApp.origin).searchParams.get('token');
  assert(token, 'aucun jeton dans la redirection');
  return token;
}

describe.each(Object.entries(harnesses))('Lien magique — %s', (_name, makeHarness) => {
  let harness: DatabaseHarness;
  let authApp: AuthApp;

  beforeEach(async () => {
    harness = await makeHarness();
    authApp = buildAuthApp(harness.database);
  });

  afterEach(async () => {
    vi.useRealTimers();
    await harness.dispose();
  });

  it('envoie un lien qui pointe sur l’origine publique du front, retour vers /', async () => {
    const res = await requestMagicLink(authApp.app);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: true });
    expect(authApp.emails.sent.map((email) => email.to)).toEqual([ana.email]);
    const link = magicLinkOf(authApp.emails);
    expect(link.origin).toBe(LOCAL.origin);
    expect(link.pathname).toBe('/api/auth/magic-link/verify');
    expect(link.searchParams.get('callbackURL')).toBe('/');
  });

  it('ouvre une session HttpOnly à l’ouverture du lien et redirige vers /', async () => {
    await requestMagicLink(authApp.app);

    const res = await openLink(authApp.app, magicLinkOf(authApp.emails));

    expect(res.status).toBe(302);
    expect(new URL(res.headers.get('location') ?? '', LOCAL.origin).href).toBe(`${LOCAL.origin}/`);
    const cookie = sessionCookie(res);
    assert(cookie, 'aucun cookie de session posé');
    expect(cookie.name).toBe('rf.session_token');
    expect(cookie.attributes).toContain('httponly');
    const jar = new CookieJar();
    jar.store(res);
    expect(await sessionEmail(authApp.app, jar.header())).toBe(ana.email);
  });

  it('n’ouvre aucune session à la seconde ouverture du même lien', async () => {
    await requestMagicLink(authApp.app);
    const link = magicLinkOf(authApp.emails);
    await openLink(authApp.app, link);

    const replay = await openLink(authApp.app, link);

    expect(replay.status).toBe(302);
    expect(sessionCookie(replay)).toBeUndefined();
    const location = new URL(replay.headers.get('location') ?? '', LOCAL.origin);
    expect(location.searchParams.get('error')).toBe('INVALID_TOKEN');
  });

  it('refuse 403 INVALID_CALLBACK_URL un retour vers une origine étrangère, sans envoyer d’email', async () => {
    const res = await requestMagicLink(authApp.app, {
      email: ana.email,
      callbackURL: 'https://evil.example',
    });

    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'INVALID_CALLBACK_URL' });
    expect(authApp.emails.sent).toEqual([]);
  });

  it('accepte encore le lien neuf minutes après la demande', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const requestedAt = Date.UTC(2026, 10, 7, 12, 0, 0);
    vi.setSystemTime(requestedAt);
    await requestMagicLink(authApp.app);
    vi.setSystemTime(requestedAt + 9 * 60_000);

    const res = await openLink(authApp.app, magicLinkOf(authApp.emails));

    expect(sessionCookie(res)?.value).toMatch(/\S/);
  });

  it('refuse le lien plus de dix minutes après la demande', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const requestedAt = Date.UTC(2026, 10, 7, 12, 0, 0);
    vi.setSystemTime(requestedAt);
    await requestMagicLink(authApp.app);
    vi.setSystemTime(requestedAt + 10 * 60_000 + 1_000);

    const res = await openLink(authApp.app, magicLinkOf(authApp.emails));

    expect(sessionCookie(res)).toBeUndefined();
    const location = new URL(res.headers.get('location') ?? '', LOCAL.origin);
    expect(location.searchParams.get('error')).toBe('INVALID_TOKEN');
  });
});

describe('Lien magique — Postgres (stockage du jeton)', () => {
  const client = new PGlite();
  const db = drizzle({ client, schema });

  beforeEach(async () => {
    await migrate(db, { migrationsFolder: 'server/db/migrations' });
  });

  afterEach(async () => {
    await client.close();
  });

  it('ne stocke que l’empreinte du jeton envoyé par email', async () => {
    const authApp = buildAuthApp({ kind: 'drizzle', db });
    await requestMagicLink(authApp.app);
    const sentToken = magicLinkOf(authApp.emails).searchParams.get('token');
    assert(sentToken, 'aucun jeton dans le lien');

    const rows = await db.select().from(schema.verifications);

    const magicLinkRows = rows.filter((row) => row.identifier.startsWith('magic-link:'));
    expect(magicLinkRows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(sentToken);
  });
});

describe.each(Object.entries(harnesses))('Mot de passe oublié — %s', (_name, makeHarness) => {
  let harness: DatabaseHarness;
  let authApp: AuthApp;

  beforeEach(async () => {
    harness = await makeHarness();
    authApp = buildAuthApp(harness.database);
  });

  afterEach(async () => {
    await harness.dispose();
  });

  it('envoie un lien qui ramène sur l’écran de réinitialisation du front, jeton en query', async () => {
    await signUpAndVerify(authApp);

    const res = await requestPasswordReset(authApp.app);

    expect(res.status).toBe(200);
    const link = linkSentTo(authApp.emails, ana.email, '/api/auth/reset-password/');
    expect(link.origin).toBe(LOCAL.origin);
    const redirect = await openLink(authApp.app, link);
    expect(redirect.status).toBe(302);
    const location = new URL(redirect.headers.get('location') ?? '', LOCAL.origin);
    expect(location.origin).toBe(LOCAL.origin);
    expect(location.pathname).toBe('/reinitialiser-mot-de-passe');
    expect(location.searchParams.get('token')).toMatch(/\S/);
  });

  it('remplace le mot de passe : l’ancien est refusé, le nouveau ouvre une session', async () => {
    await signUpAndVerify(authApp);
    await requestPasswordReset(authApp.app);
    const token = await resetTokenFrom(authApp);

    const res = await resetPassword(authApp.app, token, 'nouveau-mot-de-passe-solide');

    expect(res.status).toBe(200);
    const old = await signIn(authApp.app, ana.password);
    const renewed = await signIn(authApp.app, 'nouveau-mot-de-passe-solide');
    expect(old.status).toBe(401);
    expect(sessionCookie(old)).toBeUndefined();
    expect(renewed.status).toBe(200);
    expect(sessionCookie(renewed)?.value).toMatch(/\S/);
  });

  it('répond pareil à une demande pour un email inconnu, sans envoyer d’email', async () => {
    await signUpAndVerify(authApp);
    const unknown = 'inconnu@famille.example';

    const known = await requestPasswordReset(authApp.app);
    const stranger = await requestPasswordReset(authApp.app, unknown);

    expect(known.status).toBe(200);
    expect(stranger.status).toBe(known.status);
    expect(await stranger.json()).toEqual(await known.json());
    expect(authApp.emails.sent.filter((email) => email.to === unknown)).toEqual([]);
    expect(authApp.emails.sent.filter((email) => email.to === ana.email)).toHaveLength(2);
  });

  it('refuse une seconde réinitialisation avec le même jeton', async () => {
    await signUpAndVerify(authApp);
    await requestPasswordReset(authApp.app);
    const token = await resetTokenFrom(authApp);
    await resetPassword(authApp.app, token, 'nouveau-mot-de-passe-solide');

    const replay = await resetPassword(authApp.app, token, 'mot-de-passe-du-rejeu');

    expect(replay.status).toBe(400);
    expect(await replay.json()).toMatchObject({ code: 'INVALID_TOKEN' });
    expect((await signIn(authApp.app, 'mot-de-passe-du-rejeu')).status).toBe(401);
    expect((await signIn(authApp.app, 'nouveau-mot-de-passe-solide')).status).toBe(200);
  });
});

describe.each(Object.entries(harnesses))(
  'Pré-détournement de compte — %s',
  (_name, makeHarness) => {
    let harness: DatabaseHarness;
    let authApp: AuthApp;

    beforeEach(async () => {
      harness = await makeHarness();
      authApp = buildAuthApp(harness.database);
    });

    afterEach(async () => {
      await harness.dispose();
    });

    it('retire le mot de passe posé par un tiers quand la victime prouve son adresse par lien magique', async () => {
      const intruderPassword = 'mot-de-passe-du-tiers';
      await signUp(authApp.app, {
        name: 'Usurpateur',
        email: ana.email,
        password: intruderPassword,
        callbackURL: '/',
      });
      await requestMagicLink(authApp.app);
      const victim = await openLink(authApp.app, magicLinkOf(authApp.emails));
      const jar = new CookieJar();
      jar.store(victim);

      const intruder = await signIn(authApp.app, intruderPassword);

      expect(intruder.status).toBe(401);
      expect(sessionCookie(intruder)).toBeUndefined();
      expect(await sessionEmail(authApp.app, jar.header())).toBe(ana.email);
    });
  },
);

const signInWithGoogle = (app: AuthApp['app'], callbackURL = '/') =>
  postJson(app, '/api/auth/sign-in/social', { provider: 'google', callbackURL });

function authorizationUrlOf(body: unknown): URL {
  assert(typeof body === 'object' && body !== null && 'url' in body, 'aucune url renvoyée');
  assert(typeof body.url === 'string', 'url non textuelle');
  return new URL(body.url);
}

describe('Connexion Google', () => {
  let outboundFetch: MockInstance<typeof fetch>;

  beforeEach(() => {
    outboundFetch = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('aucun appel réseau sortant en test'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renvoie l’URL d’autorisation Google avec le retour sur l’origine publique, sans appel réseau', async () => {
    const { app } = buildAuthApp({ kind: 'memory' }, PRODUCTION, { google: GOOGLE });

    const res = await signInWithGoogle(app);

    expect(res.status).toBe(200);
    const url = authorizationUrlOf(await res.json());
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('client_id')).toBe(GOOGLE.clientId);
    expect(url.searchParams.get('redirect_uri')).toBe(
      `${PRODUCTION.origin}/api/auth/callback/google`,
    );
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('state')).toMatch(/^\S{16,}$/);
    expect(url.href).not.toContain(GOOGLE.clientSecret);
    expect(outboundFetch).not.toHaveBeenCalled();
  });

  it('refuse 403 INVALID_CALLBACK_URL un retour Google vers une origine étrangère', async () => {
    const { app } = buildAuthApp({ kind: 'memory' }, PRODUCTION, { google: GOOGLE });

    const res = await signInWithGoogle(app, 'https://evil.example');

    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'INVALID_CALLBACK_URL' });
    expect(outboundFetch).not.toHaveBeenCalled();
  });

  it('répond 404 PROVIDER_NOT_FOUND, jamais 500, quand Google n’est pas configuré', async () => {
    const { app } = buildAuthApp({ kind: 'memory' }, PRODUCTION);

    const res = await signInWithGoogle(app);

    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: 'PROVIDER_NOT_FOUND' });
    expect(outboundFetch).not.toHaveBeenCalled();
  });
});

const RESEND_API_KEY = 're_cle_factice_0123456789abcdef';

function resendDown() {
  const requests: Request[] = [];
  const fetch: typeof globalThis.fetch = (input, init) => {
    requests.push(new Request(input, init));
    return Promise.resolve(
      Response.json(
        { name: 'internal_server_error', message: 'Resend indisponible' },
        { status: 500 },
      ),
    );
  };
  return {
    requests,
    sender: createResendEmailSender({
      apiKey: RESEND_API_KEY,
      from: 'RecetteFlix <noreply@recette.example>',
      fetch,
    }),
  };
}

describe('Fournisseur d’email en panne', () => {
  it('signale l’échec d’une demande de lien magique sans détail interne ni clé', async () => {
    const resend = resendDown();
    const { app } = buildAuthApp({ kind: 'memory' }, LOCAL, { emailSender: resend.sender });

    const res = await requestMagicLink(app);

    expect(resend.requests).toHaveLength(1);
    expect(res.ok).toBe(false);
    expect(res.status).toBeGreaterThanOrEqual(500);
    const body = await res.text();
    expect(body).not.toContain(RESEND_API_KEY);
    expect(body).not.toContain('Resend indisponible');
    expect(body).not.toMatch(/\bat \S+:\d+/);
    expect(sessionCookie(res)).toBeUndefined();
  });

  it('répond pareil à une demande de réinitialisation, compte existant ou non', async () => {
    const resend = resendDown();
    const { app } = buildAuthApp({ kind: 'memory' }, LOCAL, { emailSender: resend.sender });
    await signUp(app);

    const known = await requestPasswordReset(app, ana.email);
    const unknown = await requestPasswordReset(app, 'inconnu@famille.example');

    expect(resend.requests).toHaveLength(2);
    expect(known.status).toBe(unknown.status);
    expect(await known.text()).toBe(await unknown.text());
  });
});

const updateUser = (authApp: AuthApp, jar: CookieJar, body: unknown, headers = {}) =>
  postJson(authApp.app, '/api/auth/update-user', body, {
    cookie: jar.header(),
    origin: authApp.origin,
    ...headers,
  });

async function sessionUser(authApp: AuthApp, jar: CookieJar) {
  const res = await authApp.app.request('/api/auth/get-session', {
    headers: { cookie: jar.header() },
  });
  const session = GetSessionResponseSchema.parse(await res.json());
  assert(session, 'session attendue');
  return session.user;
}

const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;

const createdAtOf = (user: unknown): unknown =>
  typeof user === 'object' && user !== null && 'createdAt' in user ? user.createdAt : undefined;

const refusedNames = [
  ['un nom vide', '   ', 'Saisissez votre nom.'],
  ['un nom de plus de 60 caractères', 'A'.repeat(61), 'Le nom ne doit pas dépasser 60 caractères.'],
  [
    'un saut de ligne',
    'Ana\nVotre compte est suspendu',
    'Le nom ne peut pas contenir de saut de ligne.',
  ],
  ['une URL', 'Ana https://evil.example', 'Le nom ne peut pas contenir d’adresse web.'],
] as const;

describe.each(Object.entries(harnesses))('Modification du nom — %s', (_name, makeHarness) => {
  let harness: DatabaseHarness;
  let authApp: AuthApp;
  let jar: CookieJar;

  beforeEach(async () => {
    harness = await makeHarness();
    authApp = buildAuthApp(harness.database);
    jar = await signUpAndVerify(authApp);
  });

  afterEach(async () => {
    await harness.dispose();
  });

  it('enregistre un nom valide, que get-session renvoie ensuite', async () => {
    const res = await updateUser(authApp, jar, { name: 'Ana Dupont-Lefèvre' });
    jar.store(res);

    expect(res.status).toBe(200);
    expect((await sessionUser(authApp, jar)).name).toBe('Ana Dupont-Lefèvre');
  });

  it('accepte un nom de 60 caractères exactement', async () => {
    const res = await updateUser(authApp, jar, { name: 'B'.repeat(60) });
    jar.store(res);

    expect(res.status).toBe(200);
    expect((await sessionUser(authApp, jar)).name).toBe('B'.repeat(60));
  });

  it.each(refusedNames)(
    'refuse 400 problem+json %s et garde le nom inchangé',
    async (_cas, name, message) => {
      const res = await updateUser(authApp, jar, { name });

      expect(res.status).toBe(400);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
      expect(await res.json()).toMatchObject({ status: 400, errors: [{ path: 'name', message }] });
      expect((await sessionUser(authApp, jar)).name).toBe(ana.name);
    },
  );

  it.each([
    ['une image', { name: 'Ana', image: 'https://evil.example/pixel.png' }],
    ['un email', { name: 'Ana', email: 'pirate@evil.example' }],
    ['une image seule', { image: 'https://evil.example/pixel.png' }],
  ])('refuse 400 problem+json un corps contenant %s, sans rien modifier', async (_cas, body) => {
    const res = await updateUser(authApp, jar, body);

    expect(res.status).toBe(400);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(await sessionUser(authApp, jar)).toMatchObject({
      name: ana.name,
      email: ana.email,
      image: null,
    });
  });

  it.each(edgeControlNames)(
    'refuse un nom %s à la modification : 400 problem+json, nom inchangé',
    async (_cas, name) => {
      const res = await updateUser(authApp, jar, { name });

      expect(res.status).toBe(400);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
      expect(await res.json()).toMatchObject({
        status: 400,
        errors: [{ path: 'name', message: 'Le nom ne peut pas contenir de saut de ligne.' }],
      });
      expect((await sessionUser(authApp, jar)).name).toBe(ana.name);
    },
  );

  it('refuse 400 problem+json une modification au corps JSON illisible, nom inchangé', async () => {
    const res = await authApp.app.request('/api/auth/update-user', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: jar.header(),
        origin: authApp.origin,
      },
      body: '{"name": "Ana Dupont", ',
    });

    expect(res.status).toBe(400);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(await res.json()).toMatchObject({ status: 400, title: 'Requête invalide' });
    expect((await sessionUser(authApp, jar)).name).toBe(ana.name);
  });

  it('refuse 415 une modification envoyée en formulaire, nom inchangé', async () => {
    const res = await authApp.app.request('/api/auth/update-user', {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        cookie: jar.header(),
        origin: authApp.origin,
      },
      body: new URLSearchParams({ name: 'Alerte https://evil.example' }).toString(),
    });

    expect(res.status).toBe(415);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect((await sessionUser(authApp, jar)).name).toBe(ana.name);
  });

  it('refuse 401 une modification sans cookie de session', async () => {
    const res = await postJson(
      authApp.app,
      '/api/auth/update-user',
      { name: 'Ana Dupont' },
      { origin: authApp.origin },
    );

    expect(res.status).toBe(401);
    expect((await sessionUser(authApp, jar)).name).toBe(ana.name);
  });

  it('refuse 403 une modification avec cookie venue d’une origine étrangère, nom inchangé', async () => {
    const res = await updateUser(
      authApp,
      jar,
      { name: 'Ana Dupont' },
      {
        origin: 'https://evil.example',
      },
    );

    expect(res.status).toBe(403);
    expect((await sessionUser(authApp, jar)).name).toBe(ana.name);
  });

  it('renvoie la date d’inscription dans une session conforme au schéma partagé', async () => {
    const res = await authApp.app.request('/api/auth/get-session', {
      headers: { cookie: jar.header() },
    });
    const raw: unknown = await res.json();

    const session = GetSessionResponseSchema.parse(raw);

    assert(typeof raw === 'object' && raw !== null && 'user' in raw);
    const sent = createdAtOf(raw.user);
    expect(sent).toMatch(ISO_INSTANT);
    expect(createdAtOf(session?.user)).toBe(sent);
  });
});

describe('Même règle de nom à l’inscription et à la modification', () => {
  it.each(refusedNames)(
    'refuse %s avec les mêmes erreurs aux deux endroits',
    async (_cas, name) => {
      const authApp = buildAuthApp({ kind: 'memory' });
      const jar = await signUpAndVerify(authApp);

      const atSignUp = await signUp(authApp.app, {
        ...ana,
        email: 'autre@famille.example',
        name,
        callbackURL: '/',
      });
      const atUpdate = await updateUser(authApp, jar, { name });

      expect(atSignUp.status).toBe(400);
      expect(atUpdate.status).toBe(400);
      const errorsOf = async (res: Response): Promise<unknown> => {
        const body: unknown = await res.json();
        assert(typeof body === 'object' && body !== null && 'errors' in body);
        return body.errors;
      };
      expect(await errorsOf(atUpdate)).toEqual(await errorsOf(atSignUp));
    },
  );
});

const NEW_PASSWORD = 'nouveau-mot-de-passe-solide';

const changePassword = (authApp: AuthApp, jar: CookieJar, body: unknown) =>
  postJson(authApp.app, '/api/auth/change-password', body, {
    cookie: jar.header(),
    origin: authApp.origin,
  });

const definePassword = (authApp: AuthApp, jar: CookieJar, body: unknown) =>
  postJson(authApp.app, '/api/me/password', body, {
    cookie: jar.header(),
    origin: authApp.origin,
  });

async function openSessionByMagicLink(authApp: AuthApp): Promise<CookieJar> {
  await requestMagicLink(authApp.app);
  const jar = new CookieJar();
  jar.store(await openLink(authApp.app, magicLinkOf(authApp.emails)));
  assert(jar.header() !== '', 'aucune session ouverte par le lien magique');
  return jar;
}

describe.each(Object.entries(harnesses))(
  'Changement de mot de passe — %s',
  (_name, makeHarness) => {
    let harness: DatabaseHarness;
    let authApp: AuthApp;
    let jar: CookieJar;

    beforeEach(async () => {
      harness = await makeHarness();
      authApp = buildAuthApp(harness.database);
      jar = await signUpAndVerify(authApp);
    });

    afterEach(async () => {
      await harness.dispose();
    });

    it('remplace le mot de passe : l’ancien est refusé à la connexion, le nouveau accepté', async () => {
      const res = await changePassword(authApp, jar, {
        currentPassword: ana.password,
        newPassword: NEW_PASSWORD,
        revokeOtherSessions: false,
      });

      expect(res.status).toBe(200);
      expect((await signIn(authApp.app, ana.password)).status).toBe(401);
      const renewed = await signIn(authApp.app, NEW_PASSWORD);
      expect(renewed.status).toBe(200);
      expect(sessionCookie(renewed)?.value).toMatch(/\S/);
    });

    it('refuse 400 INVALID_PASSWORD un mot de passe actuel erroné, mot de passe inchangé', async () => {
      const res = await changePassword(authApp, jar, {
        currentPassword: 'pas-le-bon-mot-de-passe',
        newPassword: NEW_PASSWORD,
      });

      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: 'INVALID_PASSWORD' });
      expect((await signIn(authApp.app, ana.password)).status).toBe(200);
      expect((await signIn(authApp.app, NEW_PASSWORD)).status).toBe(401);
    });

    it('refuse 400 PASSWORD_TOO_SHORT un nouveau mot de passe de 11 caractères, mot de passe inchangé', async () => {
      const res = await changePassword(authApp, jar, {
        currentPassword: ana.password,
        newPassword: 'pistou-1234',
      });

      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: 'PASSWORD_TOO_SHORT' });
      expect((await signIn(authApp.app, ana.password)).status).toBe(200);
      expect((await signIn(authApp.app, 'pistou-1234')).status).toBe(401);
    });

    it('déconnecte les autres appareils sur demande, garde la session courante, sans jeton dans la réponse', async () => {
      const otherDevice = new CookieJar();
      otherDevice.store(await signIn(authApp.app, ana.password));
      assert(otherDevice.header() !== '', 'aucune seconde session ouverte');

      const res = await changePassword(authApp, jar, {
        currentPassword: ana.password,
        newPassword: NEW_PASSWORD,
        revokeOtherSessions: true,
      });
      jar.store(res);

      expect(res.status).toBe(200);
      expect(tokenField(await res.json())).toBeNull();
      expect(await sessionEmail(authApp.app, jar.header())).toBe(ana.email);
      expect(await sessionEmail(authApp.app, otherDevice.header())).toBeUndefined();
    });
  },
);

describe.each(Object.entries(harnesses))(
  'Définition du mot de passe d’un compte ouvert par lien magique — %s',
  (_name, makeHarness) => {
    let harness: DatabaseHarness;
    let authApp: AuthApp;

    beforeEach(async () => {
      harness = await makeHarness();
      authApp = buildAuthApp(harness.database);
    });

    afterEach(async () => {
      vi.useRealTimers();
      await harness.dispose();
    });

    it('définit le mot de passe sur une session fraîche : 204, puis connexion par email et mot de passe', async () => {
      const jar = await openSessionByMagicLink(authApp);

      const res = await definePassword(authApp, jar, { newPassword: NEW_PASSWORD });

      expect(res.status).toBe(204);
      expect(await res.text()).toBe('');
      const signedIn = await signIn(authApp.app, NEW_PASSWORD);
      expect(signedIn.status).toBe(200);
      expect(sessionCookie(signedIn)?.value).toMatch(/\S/);
    });

    it('accepte encore une session ouverte il y a 9 min 59 s', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const openedAt = Date.UTC(2026, 10, 8, 12, 0, 0);
      vi.setSystemTime(openedAt);
      const jar = await openSessionByMagicLink(authApp);
      vi.setSystemTime(openedAt + 9 * 60_000 + 59_000);

      const res = await definePassword(authApp, jar, { newPassword: NEW_PASSWORD });

      expect(res.status).toBe(204);
      expect((await signIn(authApp.app, NEW_PASSWORD)).status).toBe(200);
    });

    it('refuse 403 REAUTH_REQUIRED une session ouverte il y a 10 min exactement', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const openedAt = Date.UTC(2026, 10, 8, 12, 0, 0);
      vi.setSystemTime(openedAt);
      const jar = await openSessionByMagicLink(authApp);
      vi.setSystemTime(openedAt + 10 * 60_000);

      const res = await definePassword(authApp, jar, { newPassword: NEW_PASSWORD });

      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ status: 403, code: 'REAUTH_REQUIRED' });
      expect((await signIn(authApp.app, NEW_PASSWORD)).status).toBe(401);
    });

    it('refuse 403 REAUTH_REQUIRED une session ouverte il y a 10 min 1 s, sans définir de mot de passe', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const openedAt = Date.UTC(2026, 10, 8, 12, 0, 0);
      vi.setSystemTime(openedAt);
      const jar = await openSessionByMagicLink(authApp);
      vi.setSystemTime(openedAt + 10 * 60_000 + 1_000);

      const res = await definePassword(authApp, jar, { newPassword: NEW_PASSWORD });

      expect(res.status).toBe(403);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
      expect(await res.json()).toMatchObject({ status: 403, code: 'REAUTH_REQUIRED' });
      expect((await signIn(authApp.app, NEW_PASSWORD)).status).toBe(401);
    });

    it('refuse 400 PASSWORD_ALREADY_SET à un compte qui a déjà un mot de passe, sans le remplacer', async () => {
      const jar = await signUpAndVerify(authApp);

      const res = await definePassword(authApp, jar, { newPassword: NEW_PASSWORD });

      expect(res.status).toBe(400);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
      expect(await res.json()).toMatchObject({ status: 400, code: 'PASSWORD_ALREADY_SET' });
      expect((await signIn(authApp.app, ana.password)).status).toBe(200);
      expect((await signIn(authApp.app, NEW_PASSWORD)).status).toBe(401);
    });
  },
);

const MY_SESSIONS = '/api/me/sessions';
const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const WINDOWS_EDGE =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.2849.68';
const DEVICE_IP = '203.0.113.42';
const DAY_MS = 24 * 60 * 60_000;

// Strict : un jeton, une adresse IP ou tout autre champ de Better Auth qui fuirait fait échouer la lecture.
const DeviceSessionsBodySchema = z.array(
  z.strictObject({
    id: z.string().min(1),
    current: z.boolean(),
    userAgent: z.string().min(1).nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    expiresAt: z.iso.datetime(),
  }),
);

interface Device {
  readonly jar: CookieJar;
  readonly token: string;
}

async function signInOnDevice(authApp: AuthApp, userAgent: string): Promise<Device> {
  const res = await postJson(
    authApp.app,
    '/api/auth/sign-in/email',
    { email: ana.email, password: ana.password },
    { 'user-agent': userAgent, 'x-forwarded-for': DEVICE_IP },
  );
  assert(res.status === 200, `connexion refusée (${String(res.status)})`);
  const jar = new CookieJar();
  jar.store(res);
  return { jar, token: sessionTokenOf(sessionCookie(res)) };
}

const listMySessions = (authApp: AuthApp, jar: CookieJar) =>
  authApp.app.request(MY_SESSIONS, { headers: { cookie: jar.header() } });

async function mySessions(authApp: AuthApp, jar: CookieJar) {
  const res = await listMySessions(authApp, jar);
  expect(res.status).toBe(200);
  return DeviceSessionsBodySchema.parse(await res.json());
}

async function sessionIdOn(authApp: AuthApp, jar: CookieJar, userAgent: string | null) {
  const match = (await mySessions(authApp, jar)).find((s) => s.userAgent === userAgent);
  assert(match, `aucune session pour l’appareil ${String(userAgent)}`);
  return match.id;
}

const revokeMySession = (authApp: AuthApp, jar: CookieJar, id: string) =>
  authApp.app.request(`${MY_SESSIONS}/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { cookie: jar.header(), origin: authApp.origin },
  });

describe.each(Object.entries(harnesses))('Appareils connectés — %s', (_name, makeHarness) => {
  let harness: DatabaseHarness;
  let authApp: AuthApp;

  beforeEach(async () => {
    harness = await makeHarness();
    authApp = buildAuthApp(harness.database);
  });

  afterEach(async () => {
    vi.useRealTimers();
    await harness.dispose();
  });

  it('liste les sessions actives du compte avec leur appareil, la courante marquée', async () => {
    await signUpAndVerify(authApp);
    await signInOnDevice(authApp, IPHONE_SAFARI);
    const laptop = await signInOnDevice(authApp, WINDOWS_EDGE);

    const res = await listMySessions(authApp, laptop.jar);

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    const sessions = DeviceSessionsBodySchema.parse(await res.json());
    expect(sessions).toHaveLength(3);
    expect(sessions.map(({ current, userAgent }) => ({ current, userAgent }))).toEqual(
      expect.arrayContaining([
        { current: false, userAgent: null },
        { current: false, userAgent: IPHONE_SAFARI },
        { current: true, userAgent: WINDOWS_EDGE },
      ]),
    );
  });

  it('n’expose ni jeton ni adresse IP, même pour des sessions ouvertes il y a plus de dix minutes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const openedAt = Date.UTC(2026, 10, 8, 12, 0, 0);
    vi.setSystemTime(openedAt);
    const { token: verifiedToken } = await signUpAndOpenSession(authApp);
    const phone = await signInOnDevice(authApp, IPHONE_SAFARI);
    const laptop = await signInOnDevice(authApp, WINDOWS_EDGE);
    vi.setSystemTime(openedAt + 60 * 60_000);

    const res = await listMySessions(authApp, laptop.jar);

    expect(res.status).toBe(200);
    const raw = await res.text();
    for (const token of [verifiedToken, phone.token, laptop.token]) {
      expect(raw).not.toContain(token);
    }
    expect(raw).not.toContain(DEVICE_IP);
    expect(DeviceSessionsBodySchema.parse(JSON.parse(raw))).toHaveLength(3);
  });

  it('déconnecte une autre de mes sessions : 204, son cookie n’ouvre plus rien', async () => {
    await signUpAndVerify(authApp);
    const phone = await signInOnDevice(authApp, IPHONE_SAFARI);
    const laptop = await signInOnDevice(authApp, WINDOWS_EDGE);
    const phoneSession = await sessionIdOn(authApp, laptop.jar, IPHONE_SAFARI);

    const res = await revokeMySession(authApp, laptop.jar, phoneSession);

    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    expect(await sessionEmail(authApp.app, phone.jar.header())).toBeUndefined();
    expect(await sessionEmail(authApp.app, laptop.jar.header())).toBe(ana.email);
    expect((await mySessions(authApp, laptop.jar)).map((s) => s.id)).not.toContain(phoneSession);
  });

  it('répond 404 à la révocation de la session d’un autre compte, qui reste ouverte', async () => {
    await signUpAndVerify(authApp);
    const laptop = await signInOnDevice(authApp, WINDOWS_EDGE);
    const bob = { name: 'Bob', email: 'bob@famille.example', password: 'bob-horse-battery' };
    await signUp(authApp.app, { ...bob, callbackURL: '/' });
    const bobJar = new CookieJar();
    bobJar.store(
      await openLink(authApp.app, linkSentTo(authApp.emails, bob.email, '/api/auth/verify-email')),
    );
    const [bobSession] = await mySessions(authApp, bobJar);
    assert(bobSession, 'aucune session pour Bob');

    const res = await revokeMySession(authApp, laptop.jar, bobSession.id);

    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(await res.json()).toMatchObject({ status: 404 });
    expect(await sessionEmail(authApp.app, bobJar.header())).toBe(bob.email);
  });

  it('répond 404 à la révocation d’une session inconnue', async () => {
    await signUpAndVerify(authApp);
    const laptop = await signInOnDevice(authApp, WINDOWS_EDGE);

    const res = await revokeMySession(authApp, laptop.jar, 'session-inconnue');

    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(await mySessions(authApp, laptop.jar)).toHaveLength(2);
  });

  it('refuse 409 CURRENT_SESSION la révocation de la session courante, qui reste ouverte', async () => {
    await signUpAndVerify(authApp);
    const laptop = await signInOnDevice(authApp, WINDOWS_EDGE);
    const current = await sessionIdOn(authApp, laptop.jar, WINDOWS_EDGE);

    const res = await revokeMySession(authApp, laptop.jar, current);

    expect(res.status).toBe(409);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(await res.json()).toMatchObject({ status: 409, code: 'CURRENT_SESSION' });
    expect(await sessionEmail(authApp.app, laptop.jar.header())).toBe(ana.email);
  });

  it('ne liste pas une session expirée et répond 404 à sa révocation', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const openedAt = Date.UTC(2026, 10, 1, 12, 0, 0);
    vi.setSystemTime(openedAt);
    await signUpAndVerify(authApp);
    await signInOnDevice(authApp, IPHONE_SAFARI);
    vi.setSystemTime(openedAt + 6 * DAY_MS);
    const laptop = await signInOnDevice(authApp, WINDOWS_EDGE);
    const phoneSession = await sessionIdOn(authApp, laptop.jar, IPHONE_SAFARI);
    vi.setSystemTime(openedAt + 7 * DAY_MS + 60_000);

    const listed = await mySessions(authApp, laptop.jar);
    const res = await revokeMySession(authApp, laptop.jar, phoneSession);

    expect(listed.map(({ current, userAgent }) => ({ current, userAgent }))).toEqual([
      { current: true, userAgent: WINDOWS_EDGE },
    ]);
    expect(res.status).toBe(404);
  });

  it('ne garde que la session courante après la déconnexion des autres appareils', async () => {
    const verified = await signUpAndVerify(authApp);
    const phone = await signInOnDevice(authApp, IPHONE_SAFARI);
    const laptop = await signInOnDevice(authApp, WINDOWS_EDGE);

    const res = await postJson(
      authApp.app,
      '/api/auth/revoke-other-sessions',
      {},
      { cookie: laptop.jar.header(), origin: authApp.origin },
    );

    expect(res.status).toBe(200);
    expect(
      (await mySessions(authApp, laptop.jar)).map(({ current, userAgent }) => ({
        current,
        userAgent,
      })),
    ).toEqual([{ current: true, userAgent: WINDOWS_EDGE }]);
    expect(await sessionEmail(authApp.app, phone.jar.header())).toBeUndefined();
    expect(await sessionEmail(authApp.app, verified.header())).toBeUndefined();
  });
});

const SECURITY_PAGE = '/compte/securite';
const bob = { name: 'Bob', email: 'bob@famille.example', password: 'cheval-batterie-agrafe' };
const ANA_GOOGLE = { sub: '109876543210', email: ana.email };

const LinkedAccountsBodySchema = z.array(
  z.object({ id: z.string().min(1), providerId: z.string().min(1) }),
);

async function signUpAndVerifyAs(authApp: AuthApp, user: typeof bob): Promise<CookieJar> {
  await signUp(authApp.app, { ...user, callbackURL: '/' });
  const jar = new CookieJar();
  jar.store(
    await openLink(authApp.app, linkSentTo(authApp.emails, user.email, '/api/auth/verify-email')),
  );
  assert(jar.header() !== '', `aucune session ouverte pour ${user.email}`);
  return jar;
}

async function linkedAccountsOf(authApp: AuthApp, jar: CookieJar) {
  const res = await authApp.app.request('/api/auth/list-accounts', {
    headers: { cookie: jar.header() },
  });
  expect(res.status).toBe(200);
  return LinkedAccountsBodySchema.parse(await res.json());
}

const providersOf = async (authApp: AuthApp, jar: CookieJar) =>
  (await linkedAccountsOf(authApp, jar)).map((account) => account.providerId).sort();

async function accountIdOf(authApp: AuthApp, jar: CookieJar, providerId: string) {
  const match = (await linkedAccountsOf(authApp, jar)).find((a) => a.providerId === providerId);
  assert(match, `aucune ligne ${providerId}`);
  return match.id;
}

const requestGoogleLink = (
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
async function linkGoogle(authApp: AuthApp, jar: CookieJar, profile: GoogleProfile) {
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

const unlinkAccount = (authApp: AuthApp, jar: CookieJar, accountId: string, headers = {}) =>
  postJson(
    authApp.app,
    '/api/auth/unlink-account',
    { accountId },
    { cookie: jar.header(), origin: authApp.origin, ...headers },
  );

const redirectedTo = (res: Response, origin: string): string => {
  const location = res.headers.get('location');
  assert(location, 'aucune redirection');
  const url = new URL(location, origin);
  return url.pathname + url.search;
};

describe.each(Object.entries(harnesses))('Méthodes de connexion — %s', (_name, makeHarness) => {
  let harness: DatabaseHarness;
  let authApp: AuthApp;

  beforeEach(async () => {
    harness = await makeHarness();
    authApp = buildAuthApp(harness.database, LOCAL, { google: GOOGLE });
  });

  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await harness.dispose();
  });

  it('liste une seule méthode, credential, pour un compte inscrit par mot de passe', async () => {
    const jar = await signUpAndVerify(authApp);

    expect(await providersOf(authApp, jar)).toEqual(['credential']);
  });

  it('renvoie l’URL d’autorisation Google pour lier le compte, sans appel réseau', async () => {
    const outboundFetch = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('aucun appel réseau sortant en test'));
    const jar = await signUpAndVerify(authApp);

    const res = await requestGoogleLink(authApp, jar);

    expect(res.status).toBe(200);
    const body: unknown = await res.json();
    expect(body).toMatchObject({ redirect: false });
    const url = authorizationUrlOf(body);
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('client_id')).toBe(GOOGLE.clientId);
    expect(url.searchParams.get('redirect_uri')).toBe(`${LOCAL.origin}/api/auth/callback/google`);
    expect(outboundFetch).not.toHaveBeenCalled();
  });

  it('lie Google au retour de l’autorisation et ramène sur la rubrique Sécurité', async () => {
    const jar = await signUpAndVerify(authApp);

    const res = await linkGoogle(authApp, jar, ANA_GOOGLE);

    expect(res.status).toBe(302);
    expect(redirectedTo(res, authApp.origin)).toBe(SECURITY_PAGE);
    expect(await providersOf(authApp, jar)).toEqual(['credential', 'google']);
  });

  it('refuse de lier un compte Google à une autre adresse et le dit en ?error=email_does_not_match', async () => {
    const jar = await signUpAndVerify(authApp);

    const res = await linkGoogle(authApp, jar, { sub: ANA_GOOGLE.sub, email: bob.email });

    expect(res.status).toBe(302);
    expect(redirectedTo(res, authApp.origin)).toBe(`${SECURITY_PAGE}?error=email_does_not_match`);
    expect(await providersOf(authApp, jar)).toEqual(['credential']);
  });

  it('refuse de lier un compte Google déjà lié à un autre compte', async () => {
    const bobJar = await signUpAndVerifyAs(authApp, bob);
    await linkGoogle(authApp, bobJar, { sub: ANA_GOOGLE.sub, email: bob.email });
    const jar = await signUpAndVerifyAs(authApp, ana);

    const res = await linkGoogle(authApp, jar, ANA_GOOGLE);

    expect(redirectedTo(res, authApp.origin)).toBe(
      `${SECURITY_PAGE}?error=account_already_linked_to_different_user`,
    );
    expect(await providersOf(authApp, jar)).toEqual(['credential']);
    expect(await providersOf(authApp, bobJar)).toEqual(['credential', 'google']);
  });

  it('refuse 400 FAILED_TO_UNLINK_LAST_ACCOUNT de délier la dernière méthode, qui reste utilisable', async () => {
    const jar = await signUpAndVerify(authApp);

    const res = await unlinkAccount(authApp, jar, await accountIdOf(authApp, jar, 'credential'));

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'FAILED_TO_UNLINK_LAST_ACCOUNT' });
    expect(await providersOf(authApp, jar)).toEqual(['credential']);
    expect((await signIn(authApp.app, ana.password)).status).toBe(200);
  });

  it('délie Google quand le mot de passe reste', async () => {
    const jar = await signUpAndVerify(authApp);
    await linkGoogle(authApp, jar, ANA_GOOGLE);

    const res = await unlinkAccount(authApp, jar, await accountIdOf(authApp, jar, 'google'));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: true });
    expect(await providersOf(authApp, jar)).toEqual(['credential']);
  });

  it('délie le mot de passe quand Google reste : la connexion par mot de passe est refusée ensuite', async () => {
    const jar = await signUpAndVerify(authApp);
    await linkGoogle(authApp, jar, ANA_GOOGLE);

    const res = await unlinkAccount(authApp, jar, await accountIdOf(authApp, jar, 'credential'));

    expect(res.status).toBe(200);
    expect(await providersOf(authApp, jar)).toEqual(['google']);
    expect((await signIn(authApp.app, ana.password)).status).toBe(401);
  });

  it('refuse 400 ACCOUNT_NOT_FOUND de délier la méthode d’un autre compte, qui reste intacte', async () => {
    const bobJar = await signUpAndVerifyAs(authApp, bob);
    const bobCredential = await accountIdOf(authApp, bobJar, 'credential');
    const jar = await signUpAndVerifyAs(authApp, ana);
    await linkGoogle(authApp, jar, ANA_GOOGLE);

    const res = await unlinkAccount(authApp, jar, bobCredential);

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'ACCOUNT_NOT_FOUND' });
    expect(await providersOf(authApp, bobJar)).toEqual(['credential']);
    expect(await providersOf(authApp, jar)).toEqual(['credential', 'google']);
  });

  it('accepte de délier sur une session ouverte il y a 9 min 59 s', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const openedAt = Date.UTC(2026, 10, 8, 12, 0, 0);
    vi.setSystemTime(openedAt);
    const jar = await signUpAndVerify(authApp);
    await linkGoogle(authApp, jar, ANA_GOOGLE);
    vi.setSystemTime(openedAt + 9 * 60_000 + 59_000);

    const res = await unlinkAccount(authApp, jar, await accountIdOf(authApp, jar, 'google'));

    expect(res.status).toBe(200);
    expect(await providersOf(authApp, jar)).toEqual(['credential']);
  });

  it('refuse 403 SESSION_NOT_FRESH de délier sur une session ouverte il y a 10 min 1 s, rien délié', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const openedAt = Date.UTC(2026, 10, 8, 12, 0, 0);
    vi.setSystemTime(openedAt);
    const jar = await signUpAndVerify(authApp);
    await linkGoogle(authApp, jar, ANA_GOOGLE);
    vi.setSystemTime(openedAt + 10 * 60_000 + 1_000);

    const res = await unlinkAccount(authApp, jar, await accountIdOf(authApp, jar, 'google'));

    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'SESSION_NOT_FRESH' });
    expect(await providersOf(authApp, jar)).toEqual(['credential', 'google']);
  });

  it.each([
    ['la demande de liaison', '/api/auth/link-social', { provider: 'google' }],
    ['la déliaison', '/api/auth/unlink-account', { accountId: 'account-quelconque' }],
  ])('refuse 401 %s sans session', async (_cas, path, body) => {
    const res = await postJson(authApp.app, path, body, { origin: authApp.origin });

    expect(res.status).toBe(401);
  });

  it('refuse 403 une demande de liaison avec cookie venue d’une origine étrangère', async () => {
    const jar = await signUpAndVerify(authApp);

    const res = await requestGoogleLink(authApp, jar, { origin: 'https://evil.example' });

    expect(res.status).toBe(403);
  });

  it('refuse 403 une déliaison avec cookie venue d’une origine étrangère, rien délié', async () => {
    const jar = await signUpAndVerify(authApp);
    await linkGoogle(authApp, jar, ANA_GOOGLE);

    const res = await unlinkAccount(authApp, jar, await accountIdOf(authApp, jar, 'google'), {
      origin: 'https://evil.example',
    });

    expect(res.status).toBe(403);
    expect(await providersOf(authApp, jar)).toEqual(['credential', 'google']);
  });
});

const NEW_EMAIL = 'ana.nouvelle@famille.example';

const requestEmailChange = (
  authApp: AuthApp,
  jar: CookieJar,
  newEmail: string,
  headers: Record<string, string> = {},
) =>
  postJson(
    authApp.app,
    '/api/auth/change-email',
    { newEmail, callbackURL: SECURITY_PAGE },
    { cookie: jar.header(), origin: authApp.origin, ...headers },
  );

const emailsSentAfter = (authApp: AuthApp, count: number) => authApp.emails.sent.slice(count);

const changeLinkTo = (authApp: AuthApp, to: string) =>
  linkSentTo(authApp.emails, to, '/api/auth/verify-email');

const signInWith = (authApp: AuthApp, email: string) =>
  postJson(authApp.app, '/api/auth/sign-in/email', { email, password: ana.password });

/** Ce qu’un tiers observe d’une réponse : statut, type et corps bruts. */
async function observedResponse(res: Response) {
  return { status: res.status, type: res.headers.get('content-type'), body: await res.text() };
}

describe.each(Object.entries(harnesses))(
  'Changement d’adresse email — %s',
  (_name, makeHarness) => {
    let harness: DatabaseHarness;
    let authApp: AuthApp;

    beforeEach(async () => {
      harness = await makeHarness();
      authApp = buildAuthApp(harness.database);
    });

    afterEach(async () => {
      vi.useRealTimers();
      await harness.dispose();
    });

    it('envoie un seul email, à l’ancienne adresse, et garde l’adresse du compte', async () => {
      const jar = await signUpAndVerify(authApp);
      const before = authApp.emails.sent.length;

      const res = await requestEmailChange(authApp, jar, NEW_EMAIL);

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ status: true });
      expect(emailsSentAfter(authApp, before).map((email) => email.to)).toEqual([ana.email]);
      expect((await sessionUser(authApp, jar)).email).toBe(ana.email);
    });

    it('pointe le lien de confirmation sur l’origine publique, retour vers la rubrique Sécurité', async () => {
      const jar = await signUpAndVerify(authApp);

      await requestEmailChange(authApp, jar, NEW_EMAIL);

      const link = changeLinkTo(authApp, ana.email);
      expect(link.origin).toBe(LOCAL.origin);
      expect(link.pathname).toBe('/api/auth/verify-email');
      expect(link.searchParams.get('callbackURL')).toBe(SECURITY_PAGE);
    });

    it('ne cite ni la nouvelle adresse ni le nom du compte dans l’email envoyé à l’ancienne', async () => {
      await signUp(authApp.app, { ...ana, name: 'Ana Dupont-Lefèvre', callbackURL: '/' });
      const jar = new CookieJar();
      jar.store(await openLink(authApp.app, changeLinkTo(authApp, ana.email)));
      const before = authApp.emails.sent.length;

      await requestEmailChange(authApp, jar, NEW_EMAIL);

      const [confirmation] = emailsSentAfter(authApp, before);
      assert(confirmation, 'un email de confirmation doit partir');
      expect(confirmation.subject).toBe('Confirmez le changement de votre adresse email');
      for (const part of [confirmation.subject, confirmation.text, confirmation.html]) {
        expect(part).not.toContain(NEW_EMAIL);
        expect(part).not.toContain('Dupont');
      }
    });

    it('envoie la vérification à la nouvelle adresse à l’ouverture du lien de l’ancienne, adresse inchangée', async () => {
      const jar = await signUpAndVerify(authApp);
      await requestEmailChange(authApp, jar, NEW_EMAIL);
      const before = authApp.emails.sent.length;

      const res = await openLink(authApp.app, changeLinkTo(authApp, ana.email));

      expect(res.status).toBe(302);
      expect(redirectedTo(res, authApp.origin)).toBe(SECURITY_PAGE);
      expect(emailsSentAfter(authApp, before).map((email) => email.to)).toEqual([NEW_EMAIL]);
      expect((await sessionUser(authApp, jar)).email).toBe(ana.email);
      expect((await signInWith(authApp, ana.email)).status).toBe(200);
    });

    it('change l’adresse à l’ouverture du lien de la nouvelle : la nouvelle connecte, l’ancienne plus', async () => {
      const jar = await signUpAndVerify(authApp);
      await requestEmailChange(authApp, jar, NEW_EMAIL);
      await openLink(authApp.app, changeLinkTo(authApp, ana.email));

      const res = await openLink(authApp.app, changeLinkTo(authApp, NEW_EMAIL));

      expect(res.status).toBe(302);
      expect(redirectedTo(res, authApp.origin)).toBe(SECURITY_PAGE);
      expect(sessionCookie(res)).toBeUndefined();
      const user = await sessionUser(authApp, jar);
      expect({ email: user.email, emailVerified: user.emailVerified }).toEqual({
        email: NEW_EMAIL,
        emailVerified: true,
      });
      expect((await signInWith(authApp, NEW_EMAIL)).status).toBe(200);
      expect((await signInWith(authApp, ana.email)).status).toBe(401);
    });

    it('répond comme au cas nominal quand la nouvelle adresse a déjà un compte, sans envoyer d’email', async () => {
      await signUpAndVerifyAs(authApp, bob);
      const jar = await signUpAndVerifyAs(authApp, ana);
      const before = authApp.emails.sent.length;

      const taken = await observedResponse(await requestEmailChange(authApp, jar, bob.email));
      const sentForTaken = emailsSentAfter(authApp, before);
      const nominal = await observedResponse(await requestEmailChange(authApp, jar, NEW_EMAIL));

      expect(nominal).toMatchObject({ status: 200, body: '{"status":true}' });
      expect(taken).toEqual(nominal);
      expect(sentForTaken).toEqual([]);
      expect((await sessionUser(authApp, jar)).email).toBe(ana.email);
    });

    it.each([
      ['la même adresse', ana.email],
      ['la même adresse écrite avec une autre casse', 'ANA@Famille.example'],
      ['une adresse invalide', 'ana.nouvelle@'],
      ['une adresse vide', ''],
    ])('refuse 400 %s, sans envoyer d’email', async (_cas, newEmail) => {
      const jar = await signUpAndVerify(authApp);
      const before = authApp.emails.sent.length;

      const res = await requestEmailChange(authApp, jar, newEmail);

      expect(res.status).toBe(400);
      expect(emailsSentAfter(authApp, before)).toEqual([]);
      expect((await sessionUser(authApp, jar)).email).toBe(ana.email);
    });

    it('n’exige aucune autre preuve que les liens : session ouverte il y a une heure acceptée', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const openedAt = Date.UTC(2026, 10, 8, 12, 0, 0);
      vi.setSystemTime(openedAt);
      const jar = await signUpAndVerify(authApp);
      vi.setSystemTime(openedAt + 60 * 60_000);
      const before = authApp.emails.sent.length;

      const res = await requestEmailChange(authApp, jar, NEW_EMAIL);

      expect(res.status).toBe(200);
      expect(emailsSentAfter(authApp, before).map((email) => email.to)).toEqual([ana.email]);
    });

    it('refuse 401 une demande sans session, sans envoyer d’email', async () => {
      const res = await postJson(
        authApp.app,
        '/api/auth/change-email',
        { newEmail: NEW_EMAIL, callbackURL: SECURITY_PAGE },
        { origin: authApp.origin },
      );

      expect(res.status).toBe(401);
      expect(authApp.emails.sent).toEqual([]);
    });

    it('refuse 403 une demande avec cookie venue d’une origine étrangère, sans envoyer d’email', async () => {
      const jar = await signUpAndVerify(authApp);
      const before = authApp.emails.sent.length;

      const res = await requestEmailChange(authApp, jar, NEW_EMAIL, {
        origin: 'https://evil.example',
      });

      expect(res.status).toBe(403);
      expect(emailsSentAfter(authApp, before)).toEqual([]);
    });
  },
);

const SIGN_IN_PAGE_REFUSAL = '/connexion?error=second_factor_required';
const TWO_FACTOR_NOW = Date.UTC(2026, 10, 8, 12, 0, 0);
const MINUTE_MS = 60_000;

const TwoFactorEnableBodySchema = z.object({
  totpURI: z.string().startsWith('otpauth://totp/'),
  backupCodes: z.array(z.string().min(1)).min(1),
});

interface SecondFactor {
  readonly totpURI: string;
  readonly backupCodes: readonly string[];
}

const fromBrowser = (authApp: AuthApp, jar: CookieJar, ip?: string) => ({
  cookie: jar.header(),
  origin: authApp.origin,
  ...(ip === undefined ? {} : { 'x-forwarded-for': ip }),
});

/** Activation par l’API, comme depuis l’espace personnel : mot de passe, puis premier code. */
async function enableTwoFactor(authApp: AuthApp, jar: CookieJar): Promise<SecondFactor> {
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

interface Challenge {
  readonly res: Response;
  readonly jar: CookieJar;
}

/** Connexion par mot de passe depuis un navigateur neuf : le défi vit dans son cookie. */
async function signInWithPassword(authApp: AuthApp, ip?: string): Promise<Challenge> {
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

const verifySecondFactor = (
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
function wrongTotpOf(totpURI: string): string {
  const valid = new Set([-1, 0, 1].map((step) => totpCodeFor(totpURI, Date.now() + step * 30_000)));
  const wrong = ['000000', '111111', '222222', '333333'].find((code) => !valid.has(code));
  assert(wrong, 'aucun code faux disponible');
  return wrong;
}

/** Codes faux successifs sur un même défi ; renvoie les statuts reçus. */
async function failVerifications(
  authApp: AuthApp,
  challenge: Challenge,
  totpURI: string,
  count: number,
  ip?: string,
): Promise<number[]> {
  const statuses: number[] = [];
  while (statuses.length < count) {
    const res = await verifySecondFactor(authApp, 'totp', challenge, wrongTotpOf(totpURI), ip);
    statuses.push(res.status);
  }
  return statuses;
}

/** Ce que garde un navigateur, et ce que vaut tout jeton de session émis, même effacé ensuite. */
async function expectNoSessionOpenedBy(authApp: AuthApp, res: Response): Promise<void> {
  const jar = new CookieJar();
  jar.store(res);
  expect(jar.header()).not.toContain('session_token');
  const emitted = setCookies(res).filter(
    (cookie) => cookie.name.endsWith('.session_token') && cookie.value !== '',
  );
  for (const cookie of emitted) {
    expect(await sessionEmail(authApp.app, `${cookie.name}=${cookie.value}`)).toBeUndefined();
  }
}

const signInWithGoogleIdToken = (authApp: AuthApp, profile: GoogleProfile) =>
  postJson(
    authApp.app,
    '/api/auth/sign-in/social',
    { provider: 'google', idToken: { token: signedGoogleIdToken(profile) }, callbackURL: '/' },
    { origin: authApp.origin },
  );

/** Connexion Google par redirection : autorisation demandée, puis retour de Google avec un code. */
async function signInThroughGoogleCallback(authApp: AuthApp, profile: GoogleProfile) {
  const jar = new CookieJar();
  const start = await postJson(
    authApp.app,
    '/api/auth/sign-in/social',
    { provider: 'google', callbackURL: '/', errorCallbackURL: '/connexion', disableRedirect: true },
    { origin: authApp.origin },
  );
  assert(start.status === 200, `connexion Google refusée (${String(start.status)})`);
  jar.store(start);
  const state = authorizationUrlOf(await start.json()).searchParams.get('state');
  assert(state, 'aucun state dans l’URL d’autorisation');
  const fetchSpy = stubGoogleTokenEndpoint(profile);
  try {
    return await authApp.app.request(
      `/api/auth/callback/google?code=code-factice&state=${encodeURIComponent(state)}`,
      { headers: { cookie: jar.header() } },
    );
  } finally {
    fetchSpy.mockRestore();
  }
}

describe.each(Object.entries(harnesses))(
  'Double authentification à la connexion — %s',
  (_name, makeHarness) => {
    let harness: DatabaseHarness;
    let authApp: AuthApp;

    beforeEach(async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(TWO_FACTOR_NOW);
      harness = await makeHarness();
      authApp = buildAuthApp(harness.database, LOCAL, { google: GOOGLE });
    });

    afterEach(async () => {
      vi.useRealTimers();
      vi.restoreAllMocks();
      await harness.dispose();
    });

    it('demande le second facteur après le mot de passe, sans ouvrir de session, défi en cookie HttpOnly', async () => {
      await enableTwoFactor(authApp, await signUpAndVerify(authApp));

      const { res, jar } = await signInWithPassword(authApp);

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ twoFactorRedirect: true, twoFactorMethods: ['totp'] });
      await expectNoSessionOpenedBy(authApp, res);
      const challenge = setCookies(res).find((cookie) => cookie.name === 'rf.two_factor');
      assert(challenge, 'aucun cookie de défi posé');
      expect(challenge.value).toMatch(/\S/);
      expect(challenge.attributes).toContain('httponly');
      expect(await sessionEmail(authApp.app, jar.header())).toBeUndefined();
    });

    it('ouvre la session avec le code de l’application, sans exposer de jeton', async () => {
      const { totpURI } = await enableTwoFactor(authApp, await signUpAndVerify(authApp));
      const challenge = await signInWithPassword(authApp);

      const res = await verifySecondFactor(authApp, 'totp', challenge, totpCodeFor(totpURI));

      expect(res.status).toBe(200);
      expect(tokenField(await res.json())).toBeNull();
      challenge.jar.store(res);
      expect(challenge.jar.header()).not.toContain('two_factor');
      expect(await sessionEmail(authApp.app, challenge.jar.header())).toBe(ana.email);
    });

    it('refuse 401 INVALID_CODE un code faux, sans ouvrir de session', async () => {
      const { totpURI } = await enableTwoFactor(authApp, await signUpAndVerify(authApp));
      const challenge = await signInWithPassword(authApp);

      const res = await verifySecondFactor(authApp, 'totp', challenge, wrongTotpOf(totpURI));

      expect(res.status).toBe(401);
      expect(await res.json()).toMatchObject({ code: 'INVALID_CODE' });
      await expectNoSessionOpenedBy(authApp, res);
    });

    it('ouvre la session avec un code de secours, sans exposer de jeton', async () => {
      const { backupCodes } = await enableTwoFactor(authApp, await signUpAndVerify(authApp));
      const [backupCode = ''] = backupCodes;
      const challenge = await signInWithPassword(authApp);

      const res = await verifySecondFactor(authApp, 'backup-code', challenge, backupCode);

      expect(res.status).toBe(200);
      expect(tokenField(await res.json())).toBeNull();
      challenge.jar.store(res);
      expect(await sessionEmail(authApp.app, challenge.jar.header())).toBe(ana.email);
    });

    it('refuse 401 INVALID_BACKUP_CODE un code de secours déjà utilisé', async () => {
      const { backupCodes } = await enableTwoFactor(authApp, await signUpAndVerify(authApp));
      const [backupCode = ''] = backupCodes;
      await verifySecondFactor(
        authApp,
        'backup-code',
        await signInWithPassword(authApp),
        backupCode,
      );
      const replay = await signInWithPassword(authApp);

      const res = await verifySecondFactor(authApp, 'backup-code', replay, backupCode);

      expect(res.status).toBe(401);
      expect(await res.json()).toMatchObject({ code: 'INVALID_BACKUP_CODE' });
      await expectNoSessionOpenedBy(authApp, res);
    });

    it('brûle le défi au 6ᵉ essai après 5 codes faux, même juste, puis accepte une nouvelle connexion', async () => {
      const { totpURI } = await enableTwoFactor(authApp, await signUpAndVerify(authApp));
      const challenge = await signInWithPassword(authApp);
      const failures = await failVerifications(authApp, challenge, totpURI, 5);

      const burnt = await verifySecondFactor(authApp, 'totp', challenge, totpCodeFor(totpURI));

      expect(failures).toEqual([401, 401, 401, 401, 401]);
      expect(burnt.status).toBe(400);
      expect(await burnt.json()).toMatchObject({ code: 'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE' });
      await expectNoSessionOpenedBy(authApp, burnt);
      const restart = await signInWithPassword(authApp);
      const accepted = await verifySecondFactor(authApp, 'totp', restart, totpCodeFor(totpURI));
      expect(accepted.status).toBe(200);
    });

    it('verrouille le compte 15 minutes après 10 échecs consécutifs : 429 ACCOUNT_TEMPORARILY_LOCKED même avec le bon code', async () => {
      const { totpURI } = await enableTwoFactor(authApp, await signUpAndVerify(authApp));
      for (const ip of ['192.0.2.1', '192.0.2.2']) {
        const challenge = await signInWithPassword(authApp, ip);
        await failVerifications(authApp, challenge, totpURI, 5, ip);
      }
      const afterLock = await signInWithPassword(authApp, '192.0.2.3');

      const locked = await verifySecondFactor(
        authApp,
        'totp',
        afterLock,
        totpCodeFor(totpURI),
        '192.0.2.3',
      );

      expect(locked.status).toBe(429);
      expect(await locked.json()).toMatchObject({ code: 'ACCOUNT_TEMPORARILY_LOCKED' });
      await expectNoSessionOpenedBy(authApp, locked);
      vi.setSystemTime(Date.now() + 15 * MINUTE_MS + 1_000);
      const later = await signInWithPassword(authApp, '192.0.2.4');
      const unlocked = await verifySecondFactor(
        authApp,
        'totp',
        later,
        totpCodeFor(totpURI),
        '192.0.2.4',
      );
      expect(unlocked.status).toBe(200);
    });

    it.each(['totp', 'backup-code'] as const)(
      'refuse 400 problem+json une vérification %s qui demande un appareil de confiance, sans session ni cookie d’appareil',
      async (kind) => {
        const { totpURI, backupCodes } = await enableTwoFactor(
          authApp,
          await signUpAndVerify(authApp),
        );
        const code = kind === 'totp' ? totpCodeFor(totpURI) : (backupCodes[0] ?? '');
        const { jar } = await signInWithPassword(authApp);

        const res = await postJson(
          authApp.app,
          `/api/auth/two-factor/verify-${kind}`,
          { code, trustDevice: true },
          fromBrowser(authApp, jar),
        );

        expect(res.status).toBe(400);
        expect(res.headers.get('content-type')).toContain('application/problem+json');
        expect(setCookies(res).map((cookie) => cookie.name)).not.toContain('rf.trust_device');
        await expectNoSessionOpenedBy(authApp, res);
      },
    );

    it('redemande le code à la connexion suivante du même navigateur après une demande d’appareil de confiance', async () => {
      const { totpURI } = await enableTwoFactor(authApp, await signUpAndVerify(authApp));
      const { jar } = await signInWithPassword(authApp);
      jar.store(
        await postJson(
          authApp.app,
          '/api/auth/two-factor/verify-totp',
          { code: totpCodeFor(totpURI), trustDevice: true },
          fromBrowser(authApp, jar),
        ),
      );

      const next = await postJson(
        authApp.app,
        '/api/auth/sign-in/email',
        { email: ana.email, password: ana.password },
        fromBrowser(authApp, jar),
      );

      expect(next.status).toBe(200);
      expect(await next.json()).toEqual({ twoFactorRedirect: true, twoFactorMethods: ['totp'] });
    });

    it('refuse la session d’un lien magique et renvoie vers la connexion par mot de passe', async () => {
      await enableTwoFactor(authApp, await signUpAndVerify(authApp));
      await requestMagicLink(authApp.app);

      const res = await openLink(authApp.app, magicLinkOf(authApp.emails));

      expect(res.status).toBe(302);
      expect(redirectedTo(res, authApp.origin)).toBe(SIGN_IN_PAGE_REFUSAL);
      await expectNoSessionOpenedBy(authApp, res);
    });

    it('ne garde en base aucune session ouverte par le lien magique refusé', async () => {
      const jar = await signUpAndVerify(authApp);
      await enableTwoFactor(authApp, jar);
      await requestMagicLink(authApp.app);

      await openLink(authApp.app, magicLinkOf(authApp.emails));

      expect((await mySessions(authApp, jar)).map((session) => session.current)).toEqual([true]);
    });

    it('refuse la session du retour de Google et renvoie vers la connexion par mot de passe', async () => {
      const jar = await signUpAndVerify(authApp);
      await linkGoogle(authApp, jar, ANA_GOOGLE);
      await enableTwoFactor(authApp, jar);

      const res = await signInThroughGoogleCallback(authApp, ANA_GOOGLE);

      expect(res.status).toBe(302);
      expect(redirectedTo(res, authApp.origin)).toBe(SIGN_IN_PAGE_REFUSAL);
      await expectNoSessionOpenedBy(authApp, res);
      expect((await mySessions(authApp, jar)).map((session) => session.current)).toEqual([true]);
    });

    it('refuse 403 SECOND_FACTOR_REQUIRED la connexion Google par jeton d’identité', async () => {
      const jar = await signUpAndVerify(authApp);
      await linkGoogle(authApp, jar, ANA_GOOGLE);
      await enableTwoFactor(authApp, jar);
      stubGoogleCertsEndpoint();

      const res = await signInWithGoogleIdToken(authApp, ANA_GOOGLE);

      expect(res.status).toBe(403);
      expect(res.headers.get('content-type')).toContain('application/json');
      expect(await res.json()).toMatchObject({ code: 'SECOND_FACTOR_REQUIRED' });
      await expectNoSessionOpenedBy(authApp, res);
      expect((await mySessions(authApp, jar)).map((session) => session.current)).toEqual([true]);
    });

    it('laisse un compte 2FA connecté modifier son nom sans perdre sa session', async () => {
      const jar = await signUpAndVerify(authApp);
      await enableTwoFactor(authApp, jar);

      const res = await updateUser(authApp, jar, { name: 'Ana Dupont' });

      expect(res.status).toBe(200);
      jar.store(res);
      expect((await sessionUser(authApp, jar)).name).toBe('Ana Dupont');
    });

    it('laisse un compte 2FA connecté changer son mot de passe et garder la session reposée', async () => {
      const jar = await signUpAndVerify(authApp);
      await enableTwoFactor(authApp, jar);

      const res = await changePassword(authApp, jar, {
        currentPassword: ana.password,
        newPassword: NEW_PASSWORD,
        revokeOtherSessions: true,
      });

      expect(res.status).toBe(200);
      jar.store(res);
      expect(await sessionEmail(authApp.app, jar.header())).toBe(ana.email);
    });

    it('laisse un compte 2FA connecté lier Google sans perdre sa session', async () => {
      const jar = await signUpAndVerify(authApp);
      await enableTwoFactor(authApp, jar);

      const res = await linkGoogle(authApp, jar, ANA_GOOGLE);

      expect(redirectedTo(res, authApp.origin)).toBe(SECURITY_PAGE);
      jar.store(res);
      expect(await providersOf(authApp, jar)).toEqual(['credential', 'google']);
      expect(await sessionEmail(authApp.app, jar.header())).toBe(ana.email);
    });

    it('expose le drapeau de double authentification dans une session conforme au schéma partagé', async () => {
      const jar = await signUpAndVerify(authApp);
      await enableTwoFactor(authApp, jar);

      const res = await authApp.app.request('/api/auth/get-session', {
        headers: { cookie: jar.header() },
      });

      expect(GetSessionResponseSchema.parse(await res.json())?.user).toMatchObject({
        email: ana.email,
        twoFactorEnabled: true,
      });
    });
  },
);

describe.each(Object.entries(harnesses))(
  'Connexion sans mot de passe d’un compte sans 2FA, inchangée — %s',
  (_name, makeHarness) => {
    let harness: DatabaseHarness;
    let authApp: AuthApp;

    beforeEach(async () => {
      harness = await makeHarness();
      authApp = buildAuthApp(harness.database, LOCAL, { google: GOOGLE });
    });

    afterEach(async () => {
      vi.restoreAllMocks();
      await harness.dispose();
    });

    it('ouvre la session au retour de Google et ramène à l’adresse demandée', async () => {
      await linkGoogle(authApp, await signUpAndVerify(authApp), ANA_GOOGLE);

      const res = await signInThroughGoogleCallback(authApp, ANA_GOOGLE);

      expect(res.status).toBe(302);
      expect(redirectedTo(res, authApp.origin)).toBe('/');
      const jar = new CookieJar();
      jar.store(res);
      expect(await sessionEmail(authApp.app, jar.header())).toBe(ana.email);
    });

    it('ouvre la session de la connexion Google par jeton d’identité, sans exposer de jeton', async () => {
      await linkGoogle(authApp, await signUpAndVerify(authApp), ANA_GOOGLE);
      stubGoogleCertsEndpoint();

      const res = await signInWithGoogleIdToken(authApp, ANA_GOOGLE);

      expect(res.status).toBe(200);
      expect(tokenField(await res.json())).toBeNull();
      const jar = new CookieJar();
      jar.store(res);
      expect(await sessionEmail(authApp.app, jar.header())).toBe(ana.email);
    });

    it('ouvre la session par mot de passe seul, sans défi', async () => {
      await signUpAndVerify(authApp);

      const { res, jar } = await signInWithPassword(authApp);

      expect(res.status).toBe(200);
      expect(await res.json()).not.toHaveProperty('twoFactorRedirect');
      expect(await sessionEmail(authApp.app, jar.header())).toBe(ana.email);
    });
  },
);

describe('Double authentification — adresse redevenue non vérifiée (Postgres)', () => {
  let client: PGlite;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let authApp: AuthApp;

  beforeEach(async () => {
    client = new PGlite();
    db = drizzle({ client, schema });
    await migrate(db, { migrationsFolder: 'server/db/migrations' });
    authApp = buildAuthApp({ kind: 'drizzle', db });
  });

  afterEach(async () => {
    await client.close();
  });

  it('refuse la session ouverte par la vérification de l’adresse et renvoie vers la connexion', async () => {
    const jar = await signUpAndVerify(authApp);
    await enableTwoFactor(authApp, jar);
    await client.query(`UPDATE users SET email_verified = FALSE WHERE email = $1`, [ana.email]);
    const resend = await postJson(authApp.app, '/api/auth/send-verification-email', {
      email: ana.email,
      callbackURL: '/',
    });
    assert(resend.status === 200, `renvoi refusé (${String(resend.status)})`);

    const res = await openLink(
      authApp.app,
      linkSentTo(authApp.emails, ana.email, '/api/auth/verify-email'),
    );

    expect(res.status).toBe(302);
    expect(redirectedTo(res, authApp.origin)).toBe(SIGN_IN_PAGE_REFUSAL);
    await expectNoSessionOpenedBy(authApp, res);
  });
});

const twoFactorCommand = (
  authApp: AuthApp,
  jar: CookieJar,
  command: 'enable' | 'disable' | 'generate-backup-codes',
  body: unknown,
  headers: Record<string, string> = {},
) =>
  postJson(authApp.app, `/api/auth/two-factor/${command}`, body, {
    ...fromBrowser(authApp, jar),
    ...headers,
  });

const twoFactorEnabledOf = async (authApp: AuthApp, jar: CookieJar): Promise<boolean> =>
  (await sessionUser(authApp, jar)).twoFactorEnabled;

const secretParamOf = (totpURI: string): string => {
  const secret = new URL(totpURI).searchParams.get('secret');
  assert(secret, 'aucun secret dans l’URI TOTP');
  return secret;
};

const BackupCodesBodySchema = z.object({ backupCodes: z.array(z.string().min(1)) });

describe.each(Object.entries(harnesses))(
  'Double authentification depuis l’espace personnel — %s',
  (_name, makeHarness) => {
    let harness: DatabaseHarness;
    let authApp: AuthApp;

    beforeEach(async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(TWO_FACTOR_NOW);
      harness = await makeHarness();
      authApp = buildAuthApp(harness.database, LOCAL, { google: GOOGLE });
    });

    afterEach(async () => {
      vi.useRealTimers();
      vi.restoreAllMocks();
      await harness.dispose();
    });

    it('refuse 400 VALIDATION_ERROR une activation sans mot de passe, rien activé', async () => {
      const jar = await signUpAndVerify(authApp);

      const res = await twoFactorCommand(authApp, jar, 'enable', {});

      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
      expect(await twoFactorEnabledOf(authApp, jar)).toBe(false);
    });

    it.each(['pas-le-bon-mot-de-passe', ''])(
      'refuse 400 INVALID_PASSWORD une activation avec le mot de passe « %s », sans URI ni codes',
      async (password) => {
        const jar = await signUpAndVerify(authApp);

        const res = await twoFactorCommand(authApp, jar, 'enable', { password });

        expect(res.status).toBe(400);
        const body: unknown = await res.json();
        expect(body).toMatchObject({ code: 'INVALID_PASSWORD' });
        expect(objectKeys(body)).not.toContain('totpURI');
        expect(await twoFactorEnabledOf(authApp, jar)).toBe(false);
      },
    );

    it('refuse 400 INVALID_PASSWORD l’activation d’un compte sans mot de passe', async () => {
      const jar = await openSessionByMagicLink(authApp);

      const res = await twoFactorCommand(authApp, jar, 'enable', { password: ana.password });

      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: 'INVALID_PASSWORD' });
      expect(await twoFactorEnabledOf(authApp, jar)).toBe(false);
    });

    it('renvoie l’URI et dix codes de secours sans activer la 2FA avant le premier code', async () => {
      const jar = await signUpAndVerify(authApp);

      const res = await twoFactorCommand(authApp, jar, 'enable', { password: ana.password });

      expect(res.status).toBe(200);
      const body = TwoFactorEnableBodySchema.parse(await res.json());
      expect(body.totpURI).toMatch(/^otpauth:\/\/totp\/RecetteFlix:ana%40famille\.example\?/);
      expect(body.backupCodes).toHaveLength(10);
      jar.store(res);
      expect(await twoFactorEnabledOf(authApp, jar)).toBe(false);
      const { res: signIn } = await signInWithPassword(authApp);
      expect(await signIn.json()).not.toHaveProperty('twoFactorRedirect');
    });

    it('ne renvoie à l’activation que la méthode, l’URI et les codes de secours', async () => {
      const jar = await signUpAndVerify(authApp);

      const res = await twoFactorCommand(authApp, jar, 'enable', { password: ana.password });

      expect(objectKeys(await res.json())).toEqual(['backupCodes', 'method', 'totpURI']);
    });

    it('active la 2FA au premier code valide, sans exposer de jeton ni le secret', async () => {
      const jar = await signUpAndVerify(authApp);
      const enable = await twoFactorCommand(authApp, jar, 'enable', { password: ana.password });
      jar.store(enable);
      const { totpURI } = TwoFactorEnableBodySchema.parse(await enable.json());

      const res = await postJson(
        authApp.app,
        '/api/auth/two-factor/verify-totp',
        { code: totpCodeFor(totpURI) },
        fromBrowser(authApp, jar),
      );

      expect(res.status).toBe(200);
      const raw = await res.text();
      expect(tokenField(JSON.parse(raw))).toBeNull();
      expect(raw).not.toContain(secretParamOf(totpURI));
      jar.store(res);
      expect(await twoFactorEnabledOf(authApp, jar)).toBe(true);
    });

    it('refuse 401 INVALID_CODE un premier code faux, 2FA inactive et session conservée', async () => {
      const jar = await signUpAndVerify(authApp);
      const enable = await twoFactorCommand(authApp, jar, 'enable', { password: ana.password });
      jar.store(enable);
      const { totpURI } = TwoFactorEnableBodySchema.parse(await enable.json());

      const res = await postJson(
        authApp.app,
        '/api/auth/two-factor/verify-totp',
        { code: wrongTotpOf(totpURI) },
        fromBrowser(authApp, jar),
      );

      expect(res.status).toBe(401);
      expect(await res.json()).toMatchObject({ code: 'INVALID_CODE' });
      expect(await twoFactorEnabledOf(authApp, jar)).toBe(false);
    });

    it('refuse 400 VALIDATION_ERROR une désactivation sans mot de passe, 2FA conservée', async () => {
      const jar = await signUpAndVerify(authApp);
      await enableTwoFactor(authApp, jar);

      const res = await twoFactorCommand(authApp, jar, 'disable', {});

      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
      expect(await twoFactorEnabledOf(authApp, jar)).toBe(true);
    });

    it.each(['pas-le-bon-mot-de-passe', ''])(
      'refuse 400 INVALID_PASSWORD une désactivation avec le mot de passe « %s », 2FA conservée',
      async (password) => {
        const jar = await signUpAndVerify(authApp);
        await enableTwoFactor(authApp, jar);

        const res = await twoFactorCommand(authApp, jar, 'disable', { password });

        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({ code: 'INVALID_PASSWORD' });
        expect(await twoFactorEnabledOf(authApp, jar)).toBe(true);
      },
    );

    it('désactive avec le bon mot de passe, garde la session et ne demande plus de code', async () => {
      const jar = await signUpAndVerify(authApp);
      await enableTwoFactor(authApp, jar);

      const res = await twoFactorCommand(authApp, jar, 'disable', { password: ana.password });

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ status: true });
      jar.store(res);
      expect(await twoFactorEnabledOf(authApp, jar)).toBe(false);
      const { res: signIn } = await signInWithPassword(authApp);
      expect(await signIn.json()).not.toHaveProperty('twoFactorRedirect');
    });

    it('régénère dix codes de secours : les anciens sont refusés, un nouveau ouvre la session', async () => {
      const jar = await signUpAndVerify(authApp);
      const { backupCodes: previous } = await enableTwoFactor(authApp, jar);

      const res = await twoFactorCommand(authApp, jar, 'generate-backup-codes', {
        password: ana.password,
      });

      expect(res.status).toBe(200);
      const body: unknown = await res.json();
      expect(objectKeys(body)).toEqual(['backupCodes', 'status']);
      const { backupCodes } = BackupCodesBodySchema.parse(body);
      expect(backupCodes).toHaveLength(10);
      expect(backupCodes.filter((code) => previous.includes(code))).toEqual([]);
      const [oldCode = ''] = previous;
      const [newCode = ''] = backupCodes;
      const stale = await verifySecondFactor(
        authApp,
        'backup-code',
        await signInWithPassword(authApp),
        oldCode,
      );
      expect(stale.status).toBe(401);
      expect(await stale.json()).toMatchObject({ code: 'INVALID_BACKUP_CODE' });
      const fresh = await verifySecondFactor(
        authApp,
        'backup-code',
        await signInWithPassword(authApp),
        newCode,
      );
      expect(fresh.status).toBe(200);
    });

    it('refuse 400 INVALID_PASSWORD de régénérer les codes avec un mot de passe faux, anciens codes valides', async () => {
      const jar = await signUpAndVerify(authApp);
      const { backupCodes } = await enableTwoFactor(authApp, jar);

      const res = await twoFactorCommand(authApp, jar, 'generate-backup-codes', {
        password: 'pas-le-bon-mot-de-passe',
      });

      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: 'INVALID_PASSWORD' });
      const [code = ''] = backupCodes;
      const res2 = await verifySecondFactor(
        authApp,
        'backup-code',
        await signInWithPassword(authApp),
        code,
      );
      expect(res2.status).toBe(200);
    });

    it.each(['enable', 'disable', 'generate-backup-codes'] as const)(
      'refuse 401 la commande %s sans session',
      async (command) => {
        const res = await twoFactorCommand(authApp, new CookieJar(), command, {
          password: ana.password,
        });

        expect(res.status).toBe(401);
      },
    );

    it('refuse 403 une activation avec cookie venue d’une origine étrangère, rien activé', async () => {
      const jar = await signUpAndVerify(authApp);

      const res = await twoFactorCommand(
        authApp,
        jar,
        'enable',
        { password: ana.password },
        { origin: 'https://evil.example' },
      );

      expect(res.status).toBe(403);
      expect(await twoFactorEnabledOf(authApp, jar)).toBe(false);
    });

    it('refuse 409 TWO_FACTOR_REQUIRES_PASSWORD de délier le mot de passe d’un compte 2FA, rien délié', async () => {
      const jar = await signUpAndVerify(authApp);
      await linkGoogle(authApp, jar, ANA_GOOGLE);
      await enableTwoFactor(authApp, jar);

      const res = await unlinkAccount(authApp, jar, await accountIdOf(authApp, jar, 'credential'));

      expect(res.status).toBe(409);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
      expect(await res.json()).toMatchObject({
        type: 'about:blank',
        status: 409,
        code: 'TWO_FACTOR_REQUIRES_PASSWORD',
      });
      expect(await providersOf(authApp, jar)).toEqual(['credential', 'google']);
      const { res: signIn } = await signInWithPassword(authApp);
      expect(await signIn.json()).toEqual({ twoFactorRedirect: true, twoFactorMethods: ['totp'] });
    });

    it('délie Google d’un compte 2FA, le mot de passe restant', async () => {
      const jar = await signUpAndVerify(authApp);
      await linkGoogle(authApp, jar, ANA_GOOGLE);
      await enableTwoFactor(authApp, jar);

      const res = await unlinkAccount(authApp, jar, await accountIdOf(authApp, jar, 'google'));

      expect(res.status).toBe(200);
      expect(await providersOf(authApp, jar)).toEqual(['credential']);
    });

    it('délie le mot de passe une fois la 2FA désactivée', async () => {
      const jar = await signUpAndVerify(authApp);
      await linkGoogle(authApp, jar, ANA_GOOGLE);
      await enableTwoFactor(authApp, jar);
      jar.store(await twoFactorCommand(authApp, jar, 'disable', { password: ana.password }));

      const res = await unlinkAccount(authApp, jar, await accountIdOf(authApp, jar, 'credential'));

      expect(res.status).toBe(200);
      expect(await providersOf(authApp, jar)).toEqual(['google']);
    });
  },
);

describe.each(Object.entries(harnesses))(
  'Déliaison d’un compte protégé par la double authentification — %s',
  (_name, makeHarness) => {
    let harness: DatabaseHarness;
    let authApp: AuthApp;

    beforeEach(async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(TWO_FACTOR_NOW);
      harness = await makeHarness();
      authApp = buildAuthApp(harness.database, LOCAL, { google: GOOGLE });
    });

    afterEach(async () => {
      vi.useRealTimers();
      vi.restoreAllMocks();
      await harness.dispose();
    });

    async function protectedAccount(): Promise<CookieJar> {
      const jar = await signUpAndVerify(authApp);
      await linkGoogle(authApp, jar, ANA_GOOGLE);
      await enableTwoFactor(authApp, jar);
      return jar;
    }

    it('refuse 415 une déliaison du mot de passe envoyée en formulaire, rien délié', async () => {
      const jar = await protectedAccount();
      const credentialId = await accountIdOf(authApp, jar, 'credential');

      const res = await authApp.app.request('/api/auth/unlink-account', {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          cookie: jar.header(),
          origin: authApp.origin,
        },
        body: new URLSearchParams({ accountId: credentialId }).toString(),
      });

      expect(res.status).toBe(415);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
      expect(await providersOf(authApp, jar)).toEqual(['credential', 'google']);
    });

    it('refuse 400 problem+json une déliaison sans identifiant de compte, rien délié', async () => {
      const jar = await protectedAccount();

      const res = await postJson(
        authApp.app,
        '/api/auth/unlink-account',
        {},
        fromBrowser(authApp, jar),
      );

      expect(res.status).toBe(400);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
      expect(await res.json()).toMatchObject({ status: 400, errors: [{ path: 'accountId' }] });
      expect(await providersOf(authApp, jar)).toEqual(['credential', 'google']);
    });
  },
);
