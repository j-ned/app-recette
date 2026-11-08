import { assert, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { RecipeSchema } from '../../src/app/core/models/recipe.model.js';
import { GetSessionResponseSchema } from '../../src/app/core/models/session.model.js';
import { UserIdSchema } from '../auth/auth-service.js';
import { createInMemoryStore } from '../store.js';
import { CookieJar } from '../testing/cookies.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import {
  aTestUser,
  browserRequest,
  openMagicLinkSession,
  openSession,
  type TestSession,
} from '../testing/session.js';
import { buildTestApp, type TestApp } from '../testing/test-app.js';

const MY_RECIPES = '/api/me/recipes';

// Strict jusqu'à la recette : un champ réservé au serveur qui fuirait fait échouer la lecture.
const MyRecipesBodySchema = z.strictObject({
  recipes: z.array(z.strictObject(RecipeSchema.shape)),
  hasMore: z.boolean(),
});

const jsonRequest = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

async function publish(session: TestSession, title: string): Promise<void> {
  const res = await session.request(
    '/api/recipes',
    jsonRequest('POST', aCreateRecipeInput({ title })),
  );
  assert(res.status === 201, `création refusée (${String(res.status)})`);
}

async function myRecipesOf(session: TestSession) {
  const res = await session.request(MY_RECIPES);
  expect(res.status).toBe(200);
  return MyRecipesBodySchema.parse(await res.json());
}

async function buildAppWithTwoUsers() {
  const store = createInMemoryStore();
  const testApp = buildTestApp({ store });
  const ana = await openSession(testApp);
  const bob = await openSession(testApp, aTestUser({ name: 'Bob', email: 'bob@famille.example' }));
  return { app: testApp.app, store, ana, bob };
}

describe('GET /api/me/recipes — mes recettes', () => {
  it('refuse 401 problem+json sans session', async () => {
    const { app } = buildTestApp();

    const res = await app.request(MY_RECIPES);

    expect(res.status).toBe(401);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(await res.json()).toMatchObject({ status: 401, title: 'Authentification requise' });
  });

  it('renvoie les recettes publiées par le compte, la plus récente d’abord, éditables', async () => {
    const { ana } = await buildAppWithTwoUsers();
    await publish(ana, 'Tarte aux pommes');
    await publish(ana, 'Soupe au pistou');

    const { recipes, hasMore } = await myRecipesOf(ana);

    expect(recipes.map((recipe) => recipe.title)).toEqual(['Soupe au pistou', 'Tarte aux pommes']);
    expect(recipes.map((recipe) => recipe.canEdit)).toEqual([true, true]);
    expect(hasMore).toBe(false);
  });

  it('n’expose ni l’auteur ni son email dans la réponse', async () => {
    const { ana } = await buildAppWithTwoUsers();
    await publish(ana, 'Tarte aux pommes');

    const res = await ana.request(MY_RECIPES);

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain(ana.userId);
    expect(text).not.toContain(ana.email);
    const body: unknown = JSON.parse(text);
    expect(body).toMatchObject({ recipes: [{ title: 'Tarte aux pommes' }] });
    expect(body).not.toHaveProperty('recipes.0.ownerId');
  });

  it('ne montre à Bob ni les recettes d’Ana ni les recettes de démonstration', async () => {
    const { ana, bob } = await buildAppWithTwoUsers();
    await publish(ana, 'Tarte aux pommes');

    expect(await myRecipesOf(bob)).toEqual({ recipes: [], hasMore: false });
  });

  it.each([
    { count: 100, hasMore: false },
    { count: 101, hasMore: true },
  ])(
    'borne la liste aux 100 plus récentes et signale hasMore $hasMore pour $count recettes',
    async ({ count, hasMore }) => {
      const { store, ana } = await buildAppWithTwoUsers();
      const owner = UserIdSchema.parse(ana.userId);
      // Une seconde d'écart par recette : l'ordre « plus récente d'abord » ne dépend pas de l'horloge réelle.
      const start = Date.now();
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        for (let i = 1; i <= count; i++) {
          vi.setSystemTime(start + i * 1000);
          await store.create(aCreateRecipeInput({ title: `Recette ${String(i)}` }), owner);
        }
      } finally {
        vi.useRealTimers();
      }

      const body = await myRecipesOf(ana);

      expect(body.hasMore).toBe(hasMore);
      expect(body.recipes.map((recipe) => recipe.title)).toEqual(
        Array.from({ length: 100 }, (_, i) => `Recette ${String(count - i)}`),
      );
    },
  );
});

const MY_PASSWORD = '/api/me/password';
const VALID_PASSWORD = 'pates-au-pistou-du-dimanche';

async function signInWith(testApp: TestApp, email: string, password: string): Promise<number> {
  const res = await testApp.app.request('/api/auth/sign-in/email', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  return res.status;
}

describe('POST /api/me/password — définir un mot de passe', () => {
  it('refuse 401 problem+json sans session', async () => {
    const { app } = buildTestApp();

    const res = await app.request(
      MY_PASSWORD,
      browserRequest(jsonRequest('POST', { newPassword: 'nouveau-mot-de-passe-solide' })),
    );

    expect(res.status).toBe(401);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(await res.json()).toMatchObject({ status: 401, title: 'Authentification requise' });
  });

  it.each([
    ['de 11 caractères', 'pistou-1234'],
    ['de 129 caractères', 'p'.repeat(129)],
  ])('refuse 400 problem+json un mot de passe %s, sans le définir', async (_cas, newPassword) => {
    const testApp = buildTestApp();
    const ana = await openMagicLinkSession(testApp);

    const res = await ana.request(MY_PASSWORD, jsonRequest('POST', { newPassword }));

    expect(res.status).toBe(400);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(await res.json()).toMatchObject({ status: 400, errors: [{ path: 'newPassword' }] });
    // Rien n'a été défini : un mot de passe valide serait sinon refusé (PASSWORD_ALREADY_SET).
    const valid = await ana.request(
      MY_PASSWORD,
      jsonRequest('POST', { newPassword: VALID_PASSWORD }),
    );
    expect(valid.status).toBe(204);
  });

  it('refuse 400 problem+json un corps JSON illisible', async () => {
    const testApp = buildTestApp();
    const ana = await openMagicLinkSession(testApp);

    const res = await ana.request(MY_PASSWORD, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"newPassword": ',
    });

    expect(res.status).toBe(400);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
  });

  it('refuse 415 problem+json un mot de passe envoyé en formulaire, sans le définir', async () => {
    const testApp = buildTestApp();
    const ana = await openMagicLinkSession(testApp);

    const res = await ana.request(MY_PASSWORD, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'newPassword=nouveau-mot-de-passe-solide',
    });

    expect(res.status).toBe(415);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(await signInWith(testApp, ana.email, 'nouveau-mot-de-passe-solide')).toBe(401);
  });

  it('refuse 403 une demande avec cookie venue d’une origine étrangère, sans définir le mot de passe', async () => {
    const testApp = buildTestApp();
    const ana = await openMagicLinkSession(testApp);

    const res = await testApp.app.request(
      MY_PASSWORD,
      browserRequest(
        {
          method: 'POST',
          headers: { 'content-type': 'text/plain' },
          body: JSON.stringify({ newPassword: 'nouveau-mot-de-passe-solide' }),
        },
        { cookie: ana.cookie, origin: 'https://evil.example' },
      ),
    );

    expect(res.status).toBe(403);
    expect(await signInWith(testApp, ana.email, 'nouveau-mot-de-passe-solide')).toBe(401);
  });
});

const MY_SESSIONS = '/api/me/sessions';

const SessionRowsSchema = z.array(z.object({ id: z.string(), current: z.boolean() }));

async function openSecondSession(testApp: TestApp, session: TestSession): Promise<string> {
  const res = await testApp.app.request('/api/auth/sign-in/email', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: session.email, password: aTestUser().password }),
  });
  assert(res.status === 200, `connexion refusée (${String(res.status)})`);
  const cookie = new CookieJar();
  cookie.store(res);
  return cookie.header();
}

async function sessionEmailOf(testApp: TestApp, cookie: string): Promise<string | undefined> {
  const res = await testApp.app.request('/api/auth/get-session', { headers: { cookie } });
  return GetSessionResponseSchema.parse(await res.json())?.user.email;
}

describe('/api/me/sessions — mes appareils connectés', () => {
  it.each([
    ['la liste', 'GET', MY_SESSIONS],
    ['la révocation', 'DELETE', `${MY_SESSIONS}/session-quelconque`],
  ])('refuse 401 problem+json %s sans session', async (_cas, method, path) => {
    const { app } = buildTestApp();

    const res = await app.request(path, browserRequest({ method }));

    expect(res.status).toBe(401);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(await res.json()).toMatchObject({ status: 401, title: 'Authentification requise' });
  });

  it('refuse 403 une révocation avec cookie venue d’une origine étrangère, sans rien révoquer', async () => {
    const testApp = buildTestApp();
    const ana = await openSession(testApp);
    const otherDevice = await openSecondSession(testApp, ana);
    const listed = await ana.request(MY_SESSIONS);
    expect(listed.status).toBe(200);
    const other = SessionRowsSchema.parse(await listed.json()).find((s) => !s.current);
    assert(other, 'aucune autre session listée');

    const res = await testApp.app.request(
      `${MY_SESSIONS}/${other.id}`,
      browserRequest({ method: 'DELETE' }, { cookie: ana.cookie, origin: 'https://evil.example' }),
    );

    expect(res.status).toBe(403);
    expect(await sessionEmailOf(testApp, otherDevice)).toBe(ana.email);
  });

  it('refuse 400 problem+json un identifiant de plus de 128 caractères', async () => {
    const testApp = buildTestApp();
    const ana = await openSession(testApp);

    const res = await ana.request(`${MY_SESSIONS}/${'s'.repeat(129)}`, { method: 'DELETE' });

    expect(res.status).toBe(400);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(await res.json()).toMatchObject({ status: 400, errors: [{ path: 'id' }] });
  });
});
