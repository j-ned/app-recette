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
  postJson,
  sessionUser,
  signUp,
  signUpAndVerify,
  updateUser,
} from '../testing/auth-spec-harness.js';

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
