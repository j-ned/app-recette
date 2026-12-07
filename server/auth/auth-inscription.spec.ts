import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { GetSessionResponseSchema } from '../../src/app/core/models/session.model.js';
import { CookieJar } from '../testing/cookies.js';
import {
  ana,
  type AuthApp,
  buildAuthApp,
  type DatabaseHarness,
  edgeControlNames,
  harnesses,
  LOCAL,
  memoryHarness,
  objectKeys,
  openLinkIn,
  pgliteHarness,
  postJson,
  PRODUCTION,
  sessionCookie,
  sessionTokenOf,
  signIn,
  signUp,
  signUpAndOpenSession,
  signUpAndVerify,
  signUpIn,
  tokenField,
  verificationLink,
} from '../testing/auth-spec-harness.js';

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
    const ownerBrowser = new CookieJar();
    await signUpIn(authApp.app, ownerBrowser);
    await signUp(authApp.app, {
      name: 'Usurpateur',
      email: ana.email,
      password: 'un-autre-mot-de-passe',
    });
    await openLinkIn(authApp.app, verificationLink(authApp.emails), ownerBrowser);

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

    expect(viewer).toEqual({
      kind: 'user',
      id: session.user.id,
      name: session.user.name,
      role: 'user',
      twoFactorEnabled: false,
    });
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

  it('ne distingue une adresse déjà inscrite par aucune valeur de la réponse', async () => {
    const { app } = buildAuthApp(harness.database);
    await signUp(app);
    const bobSignUp = { ...ana, email: 'bob@famille.example', callbackURL: '/' };

    const taken: unknown = await (await signUp(app)).json();
    const fresh: unknown = await (await signUp(app, bobSignUp)).json();

    // Seuls varient l'identité demandée et ce que la base tire au sort ou horodate.
    const comparable = (body: unknown): unknown => {
      assert(typeof body === 'object' && body !== null && 'user' in body);
      assert(typeof body.user === 'object' && body.user !== null);
      const user: Readonly<Record<string, unknown>> = { ...body.user };
      const volatile = ['id', 'email', 'createdAt', 'updatedAt'];
      return {
        ...body,
        user: Object.fromEntries(Object.entries(user).filter(([key]) => !volatile.includes(key))),
      };
    };
    expect(comparable(taken)).toEqual(comparable(fresh));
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
