import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterEach, assert, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { GetSessionResponseSchema } from '../../src/app/core/models/session.model.js';
import { createApp } from '../app.js';
import * as schema from '../db/schema.js';
import { createInMemoryFavoriteStore } from '../favorites/favorite-store.js';
import { createInMemoryRateLimiter, forwardedClientIp, systemClock } from '../rate-limit.js';
import { createInMemoryStore } from '../store.js';
import { CookieJar, setCookies, type SetCookie } from '../testing/cookies.js';
import { RecordingEmailSender } from '../testing/recording-email-sender.js';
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

const GOOGLE = {
  clientId: 'client-factice.apps.googleusercontent.com',
  clientSecret: 'GOCSPX-secret-factice-0123456789',
};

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
