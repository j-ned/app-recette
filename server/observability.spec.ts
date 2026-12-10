import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInMemoryRecipesAndGroups } from './groups/in-memory-recipes-and-groups.js';
import { buildTestApp } from './testing/test-app.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const requestIdOf = (res: Response): string => {
  const id = res.headers.get('x-request-id');
  if (id === null) throw new Error('Réponse sans identifiant de requête');
  return id;
};

const jsonLines = (calls: readonly (readonly unknown[])[]): unknown[] =>
  calls.map(([line]) => (typeof line === 'string' ? (JSON.parse(line) as unknown) : line));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Identifiant de requête', () => {
  it('rend un identifiant propre à chaque requête, y compris sur une erreur', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { app } = buildTestApp();

    const found = requestIdOf(await app.request('/api/health'));
    const missing = requestIdOf(await app.request('/api/inconnu'));

    expect(found).toMatch(UUID);
    expect(missing).toMatch(UUID);
    expect(missing).not.toBe(found);
  });

  it('ne reprend pas un identifiant fourni par le client', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { app } = buildTestApp();

    const res = await app.request('/api/health', {
      headers: { 'x-request-id': 'choisi-par-le-client' },
    });

    expect(requestIdOf(res)).toMatch(UUID);
  });
});

describe('Journal d’accès structuré', () => {
  it('écrit une ligne JSON par requête, reliée à la réponse par son identifiant', async () => {
    const accessLog = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    let now = 1_000;
    const { app } = buildTestApp({ clock: { now: () => (now += 7) } });

    const res = await app.request('/api/recipes?q=terme-cherche');

    expect(jsonLines(accessLog.mock.calls)).toEqual([
      {
        method: 'GET',
        path: '/api/recipes',
        status: 200,
        durationMs: 7,
        requestId: requestIdOf(res),
      },
    ]);
  });
});

describe('Erreur non gérée', () => {
  it('journalise l’identifiant rendu au client avec l’erreur', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failure = new Error('lecture impossible');
    const memory = createInMemoryRecipesAndGroups();
    vi.spyOn(memory.store, 'page').mockImplementation(() => Promise.reject(failure));
    const { app } = buildTestApp({ store: memory.store });

    const res = await app.request('/api/recipes');

    expect(res.status).toBe(500);
    expect(errorLog.mock.calls).toEqual([
      [
        'Erreur non gérée',
        { method: 'GET', path: '/api/recipes', requestId: requestIdOf(res), error: failure },
      ],
    ]);
  });
});

describe('GET /api/health/ready', () => {
  it('répond 200 quand la base répond', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { app } = buildTestApp({ ready: () => Promise.resolve() });

    const res = await app.request('/api/health/ready');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });
  });

  it('répond 503 au format problem+json, sans détail interne, quand la base ne répond pas', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failure = new Error('connect ECONNREFUSED 10.0.0.5:5432');
    const { app } = buildTestApp({ ready: () => Promise.reject(failure) });

    const res = await app.request('/api/health/ready');

    expect(res.status).toBe(503);
    expect(res.headers.get('content-type')).toBe('application/problem+json; charset=utf-8');
    expect(await res.json()).toEqual({
      type: 'about:blank',
      title: 'Base de données injoignable',
      status: 503,
    });
    expect(errorLog.mock.calls).toEqual([
      ['Base de données injoignable', { requestId: requestIdOf(res), error: failure }],
    ]);
  });

  it('garde /api/health indépendante de la base', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { app } = buildTestApp({ ready: () => Promise.reject(new Error('base coupée')) });

    const res = await app.request('/api/health');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: 'ok' });
  });
});
