import { assert, describe, expect, it } from 'vitest';
import { createApp, type AppDeps } from './app';
import { createAuth } from './auth/auth';
import { createInMemoryStore } from './store';
import { ImportFailure } from './importer';
import { createInMemoryRateLimiter, forwardedClientIp, systemClock } from './rate-limit';
import type { CreateRecipeInput } from '../src/app/core/models/recipe.model';
import { RecordingEmailSender } from './testing/recording-email-sender';

const validRecipe = {
  title: 'Pizza Margherita Napolitaine',
  synopsis: 'Tomate San Marzano, Mozzarella di Bufala et basilic frais.',
  category: 'Tendances',
  imageUrl: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=800',
  prepTimeMinutes: 20,
  cookTimeMinutes: 5,
  servings: 2,
  difficulty: 'Moyen',
  tags: ['Italien'],
  ingredients: [{ name: 'Farine', amount: '300g' }],
  steps: [{ order: 1, instruction: 'Pétrissez et laissez lever 24h.' }],
} satisfies CreateRecipeInput;

const buildApp = (overrides: Partial<AppDeps> = {}) =>
  createApp({
    store: createInMemoryStore(),
    importRecipe: () => Promise.resolve(validRecipe),
    allowedOrigins: ['https://recette.example'],
    rateLimiter: createInMemoryRateLimiter(),
    clock: systemClock,
    clientIp: forwardedClientIp,
    auth: createAuth({
      database: { kind: 'memory' },
      secret: 'test-secret-9f8e7d6c5b4a39281706f5e4d3c2b1a0',
      baseURL: 'https://recette.example',
      trustedOrigins: ['https://recette.example'],
      stage: 'local',
      emailSender: new RecordingEmailSender(),
    }),
    ...overrides,
  });

const jsonRequest = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

describe('API recettes', () => {
  it('répond 404 au format problem+json sur une route inconnue', async () => {
    const res = await buildApp().request('/api/inconnue');

    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(await res.json()).toMatchObject({ status: 404, title: 'Ressource introuvable' });
  });

  it('refuse 400 une création invalide en listant les champs fautifs', async () => {
    const res = await buildApp().request('/api/recipes', jsonRequest('POST', { title: 'X' }));

    expect(res.status).toBe(400);
    const body: unknown = await res.json();
    expect(body).toMatchObject({ status: 400, title: 'Requête invalide' });
    expect(JSON.stringify(body)).toContain('synopsis');
  });

  it('refuse 400 un corps JSON malformé', async () => {
    const res = await buildApp().request('/api/recipes', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{pas du json',
    });

    expect(res.status).toBe(400);
  });

  it('crée une recette valide et la renvoie en 201', async () => {
    const res = await buildApp().request('/api/recipes', jsonRequest('POST', validRecipe));

    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ title: validRecipe.title, isFavorite: false });
  });

  it('répond 404 à la mise à jour d’une recette inexistante', async () => {
    const res = await buildApp().request(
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
    const app = buildApp({
      importRecipe: () => Promise.reject(new ImportFailure('Impossible d’accéder au site (404)')),
    });

    const res = await app.request(
      '/api/recipes/import-url',
      jsonRequest('POST', { url: 'https://www.marmiton.org/x' }),
    );

    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ detail: 'Impossible d’accéder au site (404)' });
  });

  it('refuse 400 un import dont l’URL n’est pas en http(s)', async () => {
    const res = await buildApp().request(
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

    const res = await buildApp({ store }).request(`/api/recipes/${first.id}/favorite`, {
      method: 'PATCH',
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: first.id, isFavorite: !first.isFavorite });
  });
});

describe('Durcissement HTTP', () => {
  it('pose les en-têtes de sécurité', async () => {
    const res = await buildApp().request('/api/health');

    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN');
  });

  it('n’autorise en CORS que les origines déclarées', async () => {
    const app = buildApp();
    const allowed = await app.request('/api/health', {
      headers: { origin: 'https://recette.example' },
    });
    const denied = await app.request('/api/health', {
      headers: { origin: 'https://evil.example' },
    });

    expect(allowed.headers.get('access-control-allow-origin')).toBe('https://recette.example');
    expect(denied.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('refuse 413 un corps de requête trop volumineux', async () => {
    const huge = { ...validRecipe, synopsis: 'x'.repeat(200_000) };

    const res = await buildApp().request('/api/recipes', jsonRequest('POST', huge));

    expect(res.status).toBe(413);
  });
});

describe('Limitation de débit', () => {
  const fixedClock = { now: () => Date.UTC(2026, 10, 6, 12, 0, 30) };

  it('répond 429 avec Retry-After au-delà de 10 imports par minute et par IP', async () => {
    const app = buildApp({ clock: fixedClock });
    const importFrom = (ip: string) =>
      app.request('/api/recipes/import-url', {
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
