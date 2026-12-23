import { assert, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { AppDeps } from './app.js';
import { INITIAL_RECIPES } from '../src/app/core/data/initial-recipes.js';
import { createInMemoryStore } from './store.js';
import { ImportSaturatedError } from './errors.js';
import { ImportFailure } from './importer.js';
import type { CreateRecipeInput } from '../src/app/core/models/recipe.model.js';
import { deferred } from './testing/deferred.js';
import { aCreateRecipeInput } from './testing/recipe-builder.js';
import { publicScope } from './testing/read-scopes.js';
import { aTestUser, browserRequest, openSession, type TestSession } from './testing/session.js';
import { buildTestApp, TEST_ORIGIN } from './testing/test-app.js';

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

async function buildAppWithTwoUsers(overrides: Partial<AppDeps> = {}) {
  const testApp = buildTestApp(overrides);
  const ana = await openSession(testApp);
  const bob = await openSession(testApp, aTestUser({ name: 'Bob', email: 'bob@famille.example' }));
  return { app: testApp.app, ana, bob };
}

const ViewedRecipeSchema = z.looseObject({ id: z.string(), canEdit: z.boolean().optional() });

async function canEditFrom(res: Response, id: string): Promise<unknown> {
  expect(res.status).toBe(200);
  const body: unknown = await res.json();
  const recipes = z.array(ViewedRecipeSchema).parse(Array.isArray(body) ? body : [body]);
  return recipes.find((recipe) => recipe.id === id)?.canEdit;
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
    expect(await res.json()).toMatchObject({ title: validRecipe.title });
  });

  it.each([
    { route: 'la mise à jour', init: jsonRequest('PUT', { title: 'Nouveau' }) },
    { route: 'la suppression', init: { method: 'DELETE' } },
  ])('répond 404 à $route d’une recette inexistante', async ({ init }) => {
    const { session } = await buildSignedInApp();

    const res = await session.request('/api/recipes/absente', init);

    expect(res.status).toBe(404);
  });

  it('masque le détail d’une erreur inattendue derrière un 500 générique', async () => {
    const store = createInMemoryStore();
    const failingRead = vi
      .spyOn(store, 'page')
      .mockImplementation(() =>
        Promise.reject(new Error('connexion postgres://user:secret@host refusée')),
      );

    const res = await buildApp({ store }).request('/api/recipes');

    expect(failingRead).toHaveBeenCalledOnce();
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

  it('répond 503, et non un refus de la page, quand le serveur a trop d’imports en cours', async () => {
    const { session } = await buildSignedInApp({
      importRecipe: () => Promise.reject(new ImportSaturatedError()),
    });

    const res = await session.request(
      '/api/recipes/import-url',
      jsonRequest('POST', { url: 'https://www.marmiton.org/x' }),
    );

    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: 'IMPORT_SATURATED' });
  });

  it('refuse 429 un second import du même compte tant que le premier n’est pas fini', async () => {
    const page = deferred<CreateRecipeInput>();
    const importRecipe = vi
      .fn<(url: string) => Promise<CreateRecipeInput>>()
      .mockReturnValueOnce(page.promise)
      .mockResolvedValue(aCreateRecipeInput());
    const { session } = await buildSignedInApp({ importRecipe });
    const importPage = () =>
      session.request(
        '/api/recipes/import-url',
        jsonRequest('POST', { url: 'https://www.marmiton.org/x' }),
      );

    const first = importPage();
    await vi.waitFor(() => {
      expect(importRecipe).toHaveBeenCalledOnce();
    });
    const second = await importPage();
    page.resolve(aCreateRecipeInput());
    const finished = await first;
    const third = await importPage();

    expect(second.status).toBe(429);
    expect(await second.json()).toMatchObject({ code: 'IMPORT_ALREADY_RUNNING' });
    expect(finished.status).toBe(200);
    expect(third.status).toBe(200);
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

  it.each([
    { query: 'boeuf', title: 'Bœuf Bourguignon Traditionnel' },
    { query: 'CREMEUSES', title: 'Pâtes Cacio e Pepe Crémeuses (15 min)' },
    { query: 'venitien', title: 'Tiramisu Vénitien au Mascarpone & Espresso' },
  ])(
    'trouve « $title » en cherchant « $query », sans accents ni ligature',
    async ({ query, title }) => {
      const res = await buildApp().request(`/api/recipes?q=${encodeURIComponent(query)}`);

      const found: unknown = await res.json();
      assert(Array.isArray(found));
      expect(found.map((r: { title?: unknown }) => r.title)).toContain(title);
    },
  );

  it('refuse 400 une catégorie inconnue', async () => {
    const res = await buildApp().request('/api/recipes?category=Inexistante');

    expect(res.status).toBe(400);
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
  ];

  it.each(writeRoutes)(
    'refuse 401 $route sans session, sans rien modifier',
    async ({ path, init }) => {
      const store = createInMemoryStore();
      const before = await store.getAll(publicScope);
      const [target] = before;
      assert(target);

      const res = await buildApp({ store }).request(path(target.id), browserRequest(init));

      await expectProblem(res, 401);
      expect(await store.getAll(publicScope)).toEqual(before);
    },
  );

  it.each(writeRoutes)(
    'refuse 401 $route avec le cookie d’une session fermée, sans rien modifier',
    async ({ path, init }) => {
      const store = createInMemoryStore();
      const testApp = buildTestApp({ store });
      const session = await openSession(testApp);
      await session.signOut();
      const before = await store.getAll(publicScope);
      const [target] = before;
      assert(target);

      const res = await session.request(path(target.id), init);

      await expectProblem(res, 401);
      expect(await store.getAll(publicScope)).toEqual(before);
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

  it('conserve les champs absents d’une mise à jour partielle', async () => {
    const { app, session } = await buildSignedInApp();
    const created = await session.request(
      '/api/recipes',
      jsonRequest('POST', aCreateRecipeInput({ tags: ['Italien', 'Four'] })),
    );
    const { id } = CreatedRecipeSchema.parse(await created.json());

    const res = await session.request(`/api/recipes/${id}`, jsonRequest('PUT', { title: 'Revue' }));

    expect(res.status).toBe(200);
    expect(await (await app.request(`/api/recipes/${id}`)).json()).toMatchObject({
      title: 'Revue',
      tags: ['Italien', 'Four'],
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
    const [first] = await store.getAll(publicScope);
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
    const before = await store.getAll(publicScope);
    const { app, session } = await buildSignedInApp({ store });

    const res = await app.request(
      '/api/recipes',
      browserRequest(plainTextCreation, { cookie: session.cookie, origin: FOREIGN_ORIGIN }),
    );

    await expectProblem(res, 403);
    expect(await store.getAll(publicScope)).toEqual(before);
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
    const before = await store.getAll(publicScope);
    const { app, session } = await buildSignedInApp({ store });

    const res = await app.request(
      '/api/recipes',
      browserRequest(plainTextCreation, { cookie: session.cookie, origin: TEST_ORIGIN }),
    );

    await expectProblem(res, 400);
    expect(await store.getAll(publicScope)).toEqual(before);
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

describe('Écritures réservées à l’auteur', () => {
  const authorWrites = [
    { route: 'PUT /api/recipes/:id', init: jsonRequest('PUT', { title: 'Titre détourné' }) },
    { route: 'DELETE /api/recipes/:id', init: { method: 'DELETE' } },
  ];

  it('ignore un auteur forgé dans le corps de la création : la recette appartient à l’appelant', async () => {
    const { ana, bob } = await buildAppWithTwoUsers();
    const forged = {
      ...validRecipe,
      ownerId: bob.userId,
      owner_id: bob.userId,
      userId: bob.userId,
    };
    const created = await ana.request('/api/recipes', jsonRequest('POST', forged));
    assert(created.status === 201, `création refusée (${String(created.status)})`);
    const { id } = CreatedRecipeSchema.parse(await created.json());

    const byBob = await bob.request(`/api/recipes/${id}`, jsonRequest('PUT', { title: 'Par Bob' }));
    const byAna = await ana.request(`/api/recipes/${id}`, jsonRequest('PUT', { title: 'Par Ana' }));

    await expectProblem(byBob, 403);
    expect(byAna.status).toBe(200);
  });

  it('ignore un auteur forgé dans le corps d’une mise à jour : l’auteur reste inchangé', async () => {
    const { ana, bob } = await buildAppWithTwoUsers();
    const id = await createOwnRecipe(ana);
    const handOver = { title: 'Cédée ?', ownerId: bob.userId, owner_id: bob.userId };
    const updated = await ana.request(`/api/recipes/${id}`, jsonRequest('PUT', handOver));
    assert(updated.status === 200, `mise à jour refusée (${String(updated.status)})`);

    const byBob = await bob.request(`/api/recipes/${id}`, { method: 'DELETE' });

    await expectProblem(byBob, 403);
    expect((await ana.request(`/api/recipes/${id}`)).status).toBe(200);
  });

  it.each(authorWrites)(
    'refuse 403 $route sur la recette d’un autre utilisateur, sans rien modifier',
    async ({ init }) => {
      const { app, ana, bob } = await buildAppWithTwoUsers();
      const id = await createOwnRecipe(ana);

      const res = await bob.request(`/api/recipes/${id}`, init);

      await expectProblem(res, 403);
      const after = await app.request(`/api/recipes/${id}`);
      expect(after.status).toBe(200);
      expect(await after.json()).toMatchObject({ id, title: validRecipe.title });
    },
  );

  it.each(authorWrites)(
    'refuse 403 $route sur une recette de démonstration à tout utilisateur connecté, sans rien modifier',
    async ({ init }) => {
      const store = createInMemoryStore();
      const before = await store.getAll(publicScope);
      const [demo] = before;
      assert(demo);
      const { session } = await buildSignedInApp({ store });

      const res = await session.request(`/api/recipes/${demo.id}`, init);

      await expectProblem(res, 403);
      expect(await store.getAll(publicScope)).toEqual(before);
    },
  );
});

describe('Le catalogue dit qui peut éditer', () => {
  const reads = [
    { read: 'la liste', path: () => '/api/recipes' },
    { read: 'le détail', path: (id: string) => `/api/recipes/${id}` },
  ];

  describe.each(reads)('$read', ({ path }) => {
    it('expose canEdit vrai à l’auteur', async () => {
      const { ana } = await buildAppWithTwoUsers();
      const id = await createOwnRecipe(ana);

      expect(await canEditFrom(await ana.request(path(id)), id)).toBe(true);
    });

    it('expose canEdit faux à un autre utilisateur', async () => {
      const { ana, bob } = await buildAppWithTwoUsers();
      const id = await createOwnRecipe(ana);

      expect(await canEditFrom(await bob.request(path(id)), id)).toBe(false);
    });

    it('expose canEdit faux à un visiteur', async () => {
      const { app, ana } = await buildAppWithTwoUsers();
      const id = await createOwnRecipe(ana);

      expect(await canEditFrom(await app.request(path(id)), id)).toBe(false);
    });

    it('n’expose ni l’identifiant ni l’email de l’auteur, même à l’auteur', async () => {
      const { ana } = await buildAppWithTwoUsers();
      const id = await createOwnRecipe(ana);

      const res = await ana.request(path(id));

      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).not.toContain(ana.userId);
      expect(text).not.toContain(ana.email);
      const body: unknown = JSON.parse(text);
      const recipes: unknown[] = Array.isArray(body) ? body : [body];
      for (const recipe of recipes) expect(recipe).not.toHaveProperty('ownerId');
    });
  });

  it('expose canEdit faux sur chaque recette de démonstration, même à un utilisateur connecté', async () => {
    const { session } = await buildSignedInApp();

    const res = await session.request('/api/recipes');

    expect(res.status).toBe(200);
    const recipes = z.array(ViewedRecipeSchema).parse(await res.json());
    expect(recipes.map((recipe) => recipe.canEdit)).toEqual(INITIAL_RECIPES.map(() => false));
  });

  it.each([
    {
      write: 'la création',
      send: (s: TestSession) => s.request('/api/recipes', jsonRequest('POST', validRecipe)),
    },
    {
      write: 'la mise à jour',
      send: async (s: TestSession) =>
        s.request(
          `/api/recipes/${await createOwnRecipe(s)}`,
          jsonRequest('PUT', { title: 'Revue' }),
        ),
    },
  ])('répond à $write par la vue publique : canEdit vrai, auteur absent', async ({ send }) => {
    const { session } = await buildSignedInApp();

    const res = await send(session);

    const text = await res.text();
    expect(text).not.toContain(session.userId);
    expect(JSON.parse(text)).toMatchObject({ canEdit: true });
    expect(JSON.parse(text)).not.toHaveProperty('ownerId');
  });
});

const FavoriteIdsResponseSchema = z.strictObject({ recipeIds: z.array(z.string()) });

const sortedIds = (ids: readonly string[]) => [...ids].sort((a, b) => a.localeCompare(b));

async function favoriteIdsOf(session: TestSession): Promise<readonly string[]> {
  const res = await session.request('/api/me/favorites');
  expect(res.status).toBe(200);
  return sortedIds(FavoriteIdsResponseSchema.parse(await res.json()).recipeIds);
}

const favoritePath = (recipeId: string) => `/api/me/favorites/${recipeId}`;

const mergeFavorites = (session: TestSession, recipeIds: unknown) =>
  session.request('/api/me/favorites/merge', jsonRequest('POST', { recipeIds }));

describe('Favoris par compte', () => {
  const [first, second, third] = INITIAL_RECIPES.map((recipe) => recipe.id);
  assert(first && second && third, 'au moins trois recettes de démonstration');

  it('ne liste aucun favori pour un compte neuf', async () => {
    const { session } = await buildSignedInApp();

    const res = await session.request('/api/me/favorites');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ recipeIds: [] });
  });

  it('ajoute un favori par PUT, répond 204 sans corps et le liste ensuite', async () => {
    const { session } = await buildSignedInApp();

    const res = await session.request(favoritePath(first), { method: 'PUT' });

    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    expect(await favoriteIdsOf(session)).toEqual([first]);
  });

  it('isole les favoris : la recette ajoutée par Ana n’apparaît pas chez Bob', async () => {
    const { ana, bob } = await buildAppWithTwoUsers();

    await ana.request(favoritePath(first), { method: 'PUT' });

    expect(await favoriteIdsOf(ana)).toEqual([first]);
    expect(await favoriteIdsOf(bob)).toEqual([]);
  });

  it('garde une seule entrée quand le même favori est ajouté deux fois', async () => {
    const { session } = await buildSignedInApp();

    const once = await session.request(favoritePath(first), { method: 'PUT' });
    const twice = await session.request(favoritePath(first), { method: 'PUT' });

    expect([once.status, twice.status]).toEqual([204, 204]);
    expect(await favoriteIdsOf(session)).toEqual([first]);
  });

  it('laisse un compte mettre en favori la recette d’un autre, sans lui révéler l’auteur', async () => {
    const { ana, bob } = await buildAppWithTwoUsers();
    const id = await createOwnRecipe(ana);

    const res = await bob.request(favoritePath(id), { method: 'PUT' });

    expect(res.status).toBe(204);
    const listed = await bob.request('/api/me/favorites');
    const text = await listed.text();
    expect(text).not.toContain(ana.userId);
    expect(JSON.parse(text)).toEqual({ recipeIds: [id] });
  });

  it('refuse 404 un favori sur une recette inconnue, sans rien ajouter', async () => {
    const { session } = await buildSignedInApp();

    const res = await session.request(favoritePath('recette-inconnue'), { method: 'PUT' });

    await expectProblem(res, 404);
    expect(await favoriteIdsOf(session)).toEqual([]);
  });

  it('retire un favori par DELETE, répond 204 et garde les autres', async () => {
    const { session } = await buildSignedInApp();
    await session.request(favoritePath(first), { method: 'PUT' });
    await session.request(favoritePath(second), { method: 'PUT' });

    const res = await session.request(favoritePath(first), { method: 'DELETE' });

    expect(res.status).toBe(204);
    expect(await favoriteIdsOf(session)).toEqual([second]);
  });

  it('répond 204 au retrait d’un favori absent, sans rien changer', async () => {
    const { session } = await buildSignedInApp();
    await session.request(favoritePath(first), { method: 'PUT' });

    const res = await session.request(favoritePath(second), { method: 'DELETE' });

    expect(res.status).toBe(204);
    expect(await favoriteIdsOf(session)).toEqual([first]);
  });

  it('fusionne une liste et renvoie l’union avec les favoris existants', async () => {
    const { session } = await buildSignedInApp();
    await session.request(favoritePath(first), { method: 'PUT' });

    const res = await mergeFavorites(session, [second, third]);

    expect(res.status).toBe(200);
    const merged = sortedIds(FavoriteIdsResponseSchema.parse(await res.json()).recipeIds);
    expect(merged).toEqual(sortedIds([first, second, third]));
    expect(await favoriteIdsOf(session)).toEqual(sortedIds([first, second, third]));
  });

  it('dédoublonne une fusion qui répète des ids ou reprend un favori existant', async () => {
    const { session } = await buildSignedInApp();
    await session.request(favoritePath(first), { method: 'PUT' });

    const res = await mergeFavorites(session, [first, second, second]);

    expect(res.status).toBe(200);
    const merged = sortedIds(FavoriteIdsResponseSchema.parse(await res.json()).recipeIds);
    expect(merged).toEqual(sortedIds([first, second]));
  });

  it('ignore les ids inconnus d’une fusion', async () => {
    const { session } = await buildSignedInApp();

    const res = await mergeFavorites(session, ['recette-inconnue', second]);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ recipeIds: [second] });
    expect(await favoriteIdsOf(session)).toEqual([second]);
  });

  it('accepte une fusion de 500 ids', async () => {
    const { session } = await buildSignedInApp();
    const unknown = Array.from({ length: 499 }, (_, i) => `inconnue-${String(i)}`);

    const res = await mergeFavorites(session, [first, ...unknown]);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ recipeIds: [first] });
  });

  it('refuse 400 une fusion de plus de 500 ids, sans rien ajouter', async () => {
    const { session } = await buildSignedInApp();
    const unknown = Array.from({ length: 500 }, (_, i) => `inconnue-${String(i)}`);

    const res = await mergeFavorites(session, [first, ...unknown]);

    await expectProblem(res, 400);
    expect(await favoriteIdsOf(session)).toEqual([]);
  });

  it('refuse 400 une fusion dont la liste n’est pas un tableau d’ids', async () => {
    const { session } = await buildSignedInApp();

    const res = await mergeFavorites(session, first);

    await expectProblem(res, 400);
    expect(await favoriteIdsOf(session)).toEqual([]);
  });

  it.each([
    { route: 'GET /api/me/favorites', path: '/api/me/favorites', init: { method: 'GET' } },
    {
      route: 'PUT /api/me/favorites/:recipeId',
      path: '/api/me/favorites/x',
      init: { method: 'PUT' },
    },
    {
      route: 'DELETE /api/me/favorites/:recipeId',
      path: '/api/me/favorites/x',
      init: { method: 'DELETE' },
    },
    {
      route: 'POST /api/me/favorites/merge',
      path: '/api/me/favorites/merge',
      init: jsonRequest('POST', { recipeIds: ['x'] }),
    },
  ])('refuse 401 $route sans session', async ({ path, init }) => {
    const res = await buildApp().request(path, browserRequest(init));

    expect(res.status).toBe(401);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(await res.json()).toMatchObject({ type: 'about:blank', status: 401 });
  });
});

describe('Le favori n’est plus une propriété de la recette', () => {
  it.each([
    { read: 'la liste', path: () => '/api/recipes' },
    { read: 'le détail', path: (id: string) => `/api/recipes/${id}` },
  ])('sert $read sans favori global', async ({ path }) => {
    const { session } = await buildSignedInApp();
    const id = await createOwnRecipe(session);

    const res = await session.request(path(id));

    expect(res.status).toBe(200);
    const body: unknown = await res.json();
    const recipes = z.array(ViewedRecipeSchema).parse(Array.isArray(body) ? body : [body]);
    expect(recipes.filter((recipe) => 'isFavorite' in recipe).map((r) => r.id)).toEqual([]);
  });

  it.each([
    {
      write: 'la création',
      status: 201,
      send: (s: TestSession) =>
        s.request('/api/recipes', jsonRequest('POST', { ...validRecipe, isFavorite: true })),
    },
    {
      write: 'la mise à jour',
      status: 200,
      send: async (s: TestSession) =>
        s.request(
          `/api/recipes/${await createOwnRecipe(s)}`,
          jsonRequest('PUT', { title: 'Revue', isFavorite: true }),
        ),
    },
  ])(
    'ignore un isFavorite envoyé à $write : ni stocké, ni ajouté aux favoris',
    async ({ send, status }) => {
      const { app, session } = await buildSignedInApp();

      const res = await send(session);

      expect(res.status).toBe(status);
      const { id } = CreatedRecipeSchema.parse(await res.json());
      expect(await (await app.request(`/api/recipes/${id}`)).json()).not.toHaveProperty(
        'isFavorite',
      );
      expect(await favoriteIdsOf(session)).toEqual([]);
    },
  );

  it('refuse 404 toute bascule de favori sur la recette elle-même, partagée par tous', async () => {
    const store = createInMemoryStore();
    const before = await store.getAll(publicScope);
    const [demo] = before;
    assert(demo);
    const { session } = await buildSignedInApp({ store });

    const res = await session.request(`/api/recipes/${demo.id}/favorite`, { method: 'PATCH' });

    await expectProblem(res, 404);
    expect(await store.getAll(publicScope)).toEqual(before);
  });
});
