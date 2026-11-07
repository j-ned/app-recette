import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { GetSessionResponseSchema } from '../../src/app/core/models/session.model';
import { createApp } from '../app';
import * as schema from '../db/schema';
import { createInMemoryFavoriteStore } from '../favorites/favorite-store';
import { createInMemoryRateLimiter, forwardedClientIp, systemClock } from '../rate-limit';
import { createInMemoryStore } from '../store';
import { CookieJar, setCookies, type SetCookie } from '../testing/cookies';
import { RecordingEmailSender } from '../testing/recording-email-sender';
import { createAuth, type CreateAuthOptions } from './auth';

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

function buildAuthApp(database: AuthDatabase, config: StageConfig = LOCAL) {
  const emails = new RecordingEmailSender();
  const auth = createAuth({
    database,
    secret: SECRET,
    baseURL: config.origin,
    trustedOrigins: [config.origin],
    stage: config.stage,
    emailSender: emails,
  });
  const store = createInMemoryStore();
  const app = createApp({
    store,
    favorites: createInMemoryFavoriteStore(store),
    importRecipe: () => Promise.reject(new Error('import hors sujet')),
    allowedOrigins: [config.origin],
    rateLimiter: createInMemoryRateLimiter(),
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
