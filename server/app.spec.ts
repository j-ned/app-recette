import { assert, describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { AppDeps } from './app';
import { createInMemoryStore } from './store';
import { ImportFailure } from './importer';
import { aCreateRecipeInput } from './testing/recipe-builder';
import { browserRequest, openSession, type TestSession } from './testing/session';
import { buildTestApp, TEST_ORIGIN } from './testing/test-app';

const validRecipe = aCreateRecipeInput();

const buildApp = (overrides: Partial<AppDeps> = {}) => buildTestApp(overrides).app;

async function buildSignedInApp(overrides: Partial<AppDeps> = {}) {
  const testApp = buildTestApp(overrides);
  return { app: testApp.app, session: await openSession(testApp) };
}

const jsonRequest = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const FOREIGN_ORIGIN = 'https://evil.example';

const CreatedRecipeSchema = z.object({ id: z.string().min(1) });

async function createOwnRecipe(session: TestSession): Promise<string> {
  const res = await session.request('/api/recipes', jsonRequest('POST', validRecipe));
  assert(res.status === 201, `création refusée (${String(res.status)})`);
  return CreatedRecipeSchema.parse(await res.json()).id;
}

async function expectProblem(res: Response, status: number): Promise<void> {
  expect(res.status).toBe(status);
  expect(res.headers.get('content-type')).toContain('application/problem+json');
  expect(await res.json()).toMatchObject({ type: 'about:blank', status });
}

describe('API recettes', () => {
  it('répond 404 au format problem+json sur une route inconnue', async () => {
    const res = await buildApp().request('/api/inconnue');

    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(await res.json()).toMatchObject({ status: 404, title: 'Ressource introuvable' });
  });

  it('refuse 400 une création invalide en listant les champs fautifs', async () => {
    const { session } = await buildSignedInApp();

    const res = await session.request('/api/recipes', jsonRequest('POST', { title: 'X' }));

    expect(res.status).toBe(400);
    const body: unknown = await res.json();
    expect(body).toMatchObject({ status: 400, title: 'Requête invalide' });
    expect(JSON.stringify(body)).toContain('synopsis');
  });

  it('refuse 400 un corps JSON malformé', async () => {
    const { session } = await buildSignedInApp();

    const res = await session.request('/api/recipes', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{pas du json',
    });

    expect(res.status).toBe(400);
  });

  it('crée une recette valide et la renvoie en 201', async () => {
    const { session } = await buildSignedInApp();

    const res = await session.request('/api/recipes', jsonRequest('POST', validRecipe));

    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ title: validRecipe.title, isFavorite: false });
  });

  it('répond 404 à la mise à jour d’une recette inexistante', async () => {
    const { session } = await buildSignedInApp();

    const res = await session.request(
      '/api/recipes/absente',
      jsonRequest('PUT', { title: 'Nouveau' }),
    );

    expect(res.status).toBe(404);
  });

  it('masque le détail d’une erreur inattendue derrière un 500 générique', async () => {
    const store = createInMemoryStore();
    const failingStore = {
      ...store,
      getAll: () => Promise.reject(new Error('connexion postgres://user:secret@host refusée')),
    };

    const res = await buildApp({ store: failingStore }).request('/api/recipes');

    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toContain('secret');
    expect(JSON.parse(text)).toMatchObject({ status: 500, title: 'Erreur interne' });
  });

  it('renvoie 422 avec un message lisible quand l’import échoue de façon attendue', async () => {
    const { session } = await buildSignedInApp({
      importRecipe: () => Promise.reject(new ImportFailure('Impossible d’accéder au site (404)')),
    });

    const res = await session.request(
      '/api/recipes/import-url',
      jsonRequest('POST', { url: 'https://www.marmiton.org/x' }),
    );

    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ detail: 'Impossible d’accéder au site (404)' });
  });

  it('refuse 400 un import dont l’URL n’est pas en http(s)', async () => {
    const { session } = await buildSignedInApp();

    const res = await session.request(
      '/api/recipes/import-url',
      jsonRequest('POST', { url: 'file:///etc/passwd' }),
    );

    expect(res.status).toBe(400);
  });

  it('filtre la liste par recherche textuelle et par catégorie', async () => {
    const app = buildApp();

    const bySearch = await app.request('/api/recipes?q=burger');
    const byCategory = await app.request('/api/recipes?category=Desserts%20%26%20Douceurs');

    const found: unknown = await bySearch.json();
    assert(Array.isArray(found));
    expect(found.length).toBeGreaterThan(0);
    expect(JSON.stringify(found).toLowerCase()).toContain('burger');
    const desserts: unknown = await byCategory.json();
    expect(desserts).toEqual(
      expect.arrayContaining([expect.objectContaining({ category: 'Desserts & Douceurs' })]),
    );
    assert(Array.isArray(desserts));
    expect(
      desserts.every((r: { category?: unknown }) => r.category === 'Desserts & Douceurs'),
    ).toBe(true);
  });

  it('refuse 400 une catégorie inconnue', async () => {
    const res = await buildApp().request('/api/recipes?category=Inexistante');

    expect(res.status).toBe(400);
  });

  it('bascule le favori d’une recette existante', async () => {
    const store = createInMemoryStore();
    const [first] = await store.getAll();
    assert(first);

    const { session } = await buildSignedInApp({ store });

    const res = await session.request(`/api/recipes/${first.id}/favorite`, { method: 'PATCH' });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: first.id, isFavorite: !first.isFavorite });
  });
});

describe('Écritures réservées aux sessions', () => {
  const writeRoutes = [
    {
      route: 'POST /api/recipes',
      path: () => '/api/recipes',
      init: jsonRequest('POST', validRecipe),
    },
    {
      route: 'POST /api/recipes/import-url',
      path: () => '/api/recipes/import-url',
      init: jsonRequest('POST', { url: 'https://www.marmiton.org/x' }),
    },
    {
      route: 'PUT /api/recipes/:id',
      path: (id: string) => `/api/recipes/${id}`,
      init: jsonRequest('PUT', { title: 'Titre détourné' }),
    },
    {
      route: 'DELETE /api/recipes/:id',
      path: (id: string) => `/api/recipes/${id}`,
      init: { method: 'DELETE' },
    },
    {
      route: 'PATCH /api/recipes/:id/favorite',
      path: (id: string) => `/api/recipes/${id}/favorite`,
      init: { method: 'PATCH' },
    },
  ];

  it.each(writeRoutes)(
    'refuse 401 $route sans session, sans rien modifier',
    async ({ path, init }) => {
      const store = createInMemoryStore();
      const before = await store.getAll();
      const [target] = before;
      assert(target);

      const res = await buildApp({ store }).request(path(target.id), browserRequest(init));

      await expectProblem(res, 401);
      expect(await store.getAll()).toEqual(before);
    },
  );

  it.each(writeRoutes)(
    'refuse 401 $route avec le cookie d’une session fermée, sans rien modifier',
    async ({ path, init }) => {
      const store = createInMemoryStore();
      const testApp = buildTestApp({ store });
      const session = await openSession(testApp);
      await session.signOut();
      const before = await store.getAll();
      const [target] = before;
      assert(target);

      const res = await session.request(path(target.id), init);

      await expectProblem(res, 401);
      expect(await store.getAll()).toEqual(before);
    },
  );

  it('met à jour une recette avec une session valide', async () => {
    const { app, session } = await buildSignedInApp();
    const id = await createOwnRecipe(session);

    const res = await session.request(
      `/api/recipes/${id}`,
      jsonRequest('PUT', { title: 'Margherita revisitée' }),
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id, title: 'Margherita revisitée' });
    expect(await (await app.request(`/api/recipes/${id}`)).json()).toMatchObject({
      title: 'Margherita revisitée',
    });
  });

  it('supprime une recette avec une session valide', async () => {
    const { app, session } = await buildSignedInApp();
    const id = await createOwnRecipe(session);

    const res = await session.request(`/api/recipes/${id}`, { method: 'DELETE' });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id });
    expect((await app.request(`/api/recipes/${id}`)).status).toBe(404);
  });

  it.each([
    { read: 'la liste', path: () => '/api/recipes' },
    { read: 'le détail', path: (id: string) => `/api/recipes/${id}` },
  ])('sert $read du catalogue sans session', async ({ path }) => {
    const store = createInMemoryStore();
    const [first] = await store.getAll();
    assert(first);

    const res = await buildApp({ store }).request(path(first.id));

    expect(res.status).toBe(200);
  });
});

describe('Protection CSRF des écritures authentifiées', () => {
  const plainTextCreation = {
    method: 'POST',
    headers: { 'content-type': 'text/plain' },
    body: JSON.stringify(validRecipe),
  };

  it('refuse 403 une création en text/plain venue d’une origine étrangère, sans rien créer', async () => {
    const store = createInMemoryStore();
    const before = await store.getAll();
    const { app, session } = await buildSignedInApp({ store });

    const res = await app.request(
      '/api/recipes',
      browserRequest(plainTextCreation, { cookie: session.cookie, origin: FOREIGN_ORIGIN }),
    );

    await expectProblem(res, 403);
    expect(await store.getAll()).toEqual(before);
  });

  it('refuse 403 une suppression sans content-type venue d’une origine étrangère, sans rien supprimer', async () => {
    const { app, session } = await buildSignedInApp();
    const id = await createOwnRecipe(session);

    const res = await app.request(
      `/api/recipes/${id}`,
      browserRequest({ method: 'DELETE' }, { cookie: session.cookie, origin: FOREIGN_ORIGIN }),
    );

    await expectProblem(res, 403);
    expect((await app.request(`/api/recipes/${id}`)).status).toBe(200);
  });

  it('laisse une création en text/plain de l’origine déclarée atteindre la validation JSON', async () => {
    const store = createInMemoryStore();
    const before = await store.getAll();
    const { app, session } = await buildSignedInApp({ store });

    const res = await app.request(
      '/api/recipes',
      browserRequest(plainTextCreation, { cookie: session.cookie, origin: TEST_ORIGIN }),
    );

    await expectProblem(res, 400);
    expect(await store.getAll()).toEqual(before);
  });

  it('laisse une suppression sans content-type de l’origine déclarée aboutir', async () => {
    const { app, session } = await buildSignedInApp();
    const id = await createOwnRecipe(session);

    const res = await app.request(
      `/api/recipes/${id}`,
      browserRequest({ method: 'DELETE' }, { cookie: session.cookie, origin: TEST_ORIGIN }),
    );

    expect(res.status).toBe(200);
    expect((await app.request(`/api/recipes/${id}`)).status).toBe(404);
  });
});

describe('Durcissement HTTP', () => {
  it('pose les en-têtes de sécurité', async () => {
    const res = await buildApp().request('/api/health');

    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN');
  });

  const corsRequests = [
    { kind: 'simple', path: '/api/health', init: (origin: string) => ({ headers: { origin } }) },
    {
      kind: 'preflight',
      path: '/api/recipes',
      init: (origin: string) => ({
        method: 'OPTIONS',
        headers: {
          origin,
          'access-control-request-method': 'POST',
          'access-control-request-headers': 'content-type',
        },
      }),
    },
  ];

  it.each(corsRequests)(
    'accorde à une origine déclarée l’accès avec credentials (requête $kind)',
    async ({ path, init }) => {
      const res = await buildApp().request(path, init(TEST_ORIGIN));

      expect(res.headers.get('access-control-allow-origin')).toBe(TEST_ORIGIN);
      expect(res.headers.get('access-control-allow-credentials')).toBe('true');
    },
  );

  it.each(corsRequests)(
    'n’envoie aucun en-tête CORS à une origine inconnue (requête $kind)',
    async ({ path, init }) => {
      const res = await buildApp().request(path, init(FOREIGN_ORIGIN));

      expect([...res.headers.keys()].filter((name) => name.startsWith('access-control-'))).toEqual(
        [],
      );
    },
  );

  it('refuse 413 un corps de requête trop volumineux', async () => {
    const huge = aCreateRecipeInput({ synopsis: 'x'.repeat(200_000) });
    const { session } = await buildSignedInApp();

    const res = await session.request('/api/recipes', jsonRequest('POST', huge));

    expect(res.status).toBe(413);
  });
});

describe('Limitation de débit', () => {
  const fixedClock = { now: () => Date.UTC(2026, 10, 6, 12, 0, 30) };

  it('répond 429 avec Retry-After au-delà de 10 imports par minute et par IP', async () => {
    const { session } = await buildSignedInApp({ clock: fixedClock });
    const importFrom = (ip: string) =>
      session.request('/api/recipes/import-url', {
        ...jsonRequest('POST', { url: 'https://www.marmiton.org/x' }),
        headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
      });

    for (let i = 0; i < 10; i++) expect((await importFrom('203.0.113.7')).status).toBe(200);
    const blocked = await importFrom('203.0.113.7');
    const otherIp = await importFrom('198.51.100.9');

    expect(blocked.status).toBe(429);
    expect(blocked.headers.get('retry-after')).toBe('30');
    expect(await blocked.json()).toMatchObject({ status: 429 });
    expect(otherIp.status).toBe(200);
  });

  it('ne limite pas les lectures', async () => {
    const app = buildApp({ clock: fixedClock });

    const statuses = [];
    for (let i = 0; i < 80; i++) statuses.push((await app.request('/api/recipes')).status);

    expect(new Set(statuses)).toEqual(new Set([200]));
  });
});
