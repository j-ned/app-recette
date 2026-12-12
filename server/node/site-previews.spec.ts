import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Recipe } from '../../src/app/core/models/recipe.model.js';
import { aRecipeView as aRecipe } from '../testing/recipe-builder.js';
import { SHARE_PREVIEW_TIMEOUT_MS, withStaticSite } from './site.js';

const ORIGIN = 'https://recetteflix.example';
const INDEX =
  '<!doctype html><html lang="fr"><head><title>RecetteFlix | Générique</title><meta name="description" content="Générique"/></head><body><app-root></app-root></body></html>';
const PUBLIC_ID = '43563e87-a8d4-4b09-966d-faa36ba25b5f';
const SESSION_COOKIE = 'better-auth.session_token=secret';

const tartiflette = aRecipe({ id: PUBLIC_ID, title: 'Tartiflette', canEdit: false });
const groupOnly = aRecipe({
  id: 'r-groupe',
  title: 'Secret de famille',
  visibility: {
    kind: 'group',
    groupId: '7b0e7a40-1c4e-4d55-9a57-3f1b8e2c9d10',
    groupName: 'Famille',
  },
});

/** API simulée : sert les recettes par id, note les cookies reçus. */
const apiServing = (recipes: readonly Recipe[]) => {
  const cookies: (string | null)[] = [];
  const api = new Hono().get('/api/recipes/:id', (c) => {
    cookies.push(c.req.header('cookie') ?? null);
    const recipe = recipes.find((r) => r.id === c.req.param('id'));
    return recipe ? c.json(recipe) : c.json({ title: 'Ressource introuvable', status: 404 }, 404);
  });
  return { api, cookies };
};

let root: string;
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'recetteflix-previews-'));
  writeFileSync(join(root, 'index.html'), INDEX);
});
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const siteOver = (api: Parameters<typeof withStaticSite>[0]) =>
  withStaticSite(api, { root, connectSources: [], publicOrigin: ORIGIN });

describe('site — aperçu de partage d’une recette', () => {
  it('sert la page d’une recette publique avec son titre et ses balises de partage', async () => {
    const { api } = apiServing([tartiflette]);

    const res = await siteOver(api).request(`/recettes/${PUBLIC_ID}`);
    const html = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(res.headers.get('cache-control')).toBe('no-cache');
    expect(html).toContain('<title>Tartiflette | RecetteFlix</title>');
    expect(html).toContain('<meta property="og:title" content="Tartiflette"/>');
    expect(html).toContain('<app-root></app-root>');
  });

  it('lit la recette en anonyme, même quand le visiteur est connecté', async () => {
    const { api, cookies } = apiServing([tartiflette]);

    await siteOver(api).request(`/recettes/${PUBLIC_ID}`, { headers: { cookie: SESSION_COOKIE } });

    expect(cookies).toEqual([null]);
  });

  it.each([
    ['inexistante', 'r-absente', []],
    ['réservée à un groupe', 'r-groupe', [groupOnly]],
  ] as const)('sert la page générique pour une recette %s', async (_case, id, recipes) => {
    const { api } = apiServing(recipes);

    const res = await siteOver(api).request(`/recettes/${id}`);

    expect(res.status).toBe(200);
    expect(await res.text()).toBe(INDEX);
  });

  it('sert la page générique quand l’API échoue', async () => {
    const failing = new Hono().get('/api/recipes/:id', () => {
      throw new Error('base indisponible');
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const res = await siteOver(failing).request(`/recettes/${PUBLIC_ID}`);

    expect(res.status).toBe(200);
    expect(await res.text()).toBe(INDEX);
  });

  it('sert la page générique sans attendre une API trop lente', async () => {
    vi.useFakeTimers();
    const stuck = new Hono().get('/api/recipes/:id', () => new Promise<Response>(() => undefined));
    const pending = siteOver(stuck).request(`/recettes/${PUBLIC_ID}`);

    await vi.advanceTimersByTimeAsync(SHARE_PREVIEW_TIMEOUT_MS);
    const res = await pending;

    expect(await res.text()).toBe(INDEX);
  });

  it('borne l’attente de la recette à deux secondes', () => {
    expect(SHARE_PREVIEW_TIMEOUT_MS).toBe(2000);
  });

  it('ne lit aucune recette pour le formulaire de création', async () => {
    const { api, cookies } = apiServing([]);

    const res = await siteOver(api).request('/recettes/nouvelle');

    expect(await res.text()).toBe(INDEX);
    expect(cookies).toEqual([]);
  });
});

describe('site — plan du site', () => {
  it('liste les recettes publiques de toutes les pages du catalogue, lues en anonyme', async () => {
    const cookies: (string | null)[] = [];
    const api = new Hono().get('/api/recipes', (c) => {
      cookies.push(c.req.header('cookie') ?? null);
      const cursor = c.req.query('cursor');
      if (cursor === undefined) {
        c.header('X-Next-Cursor', 'page-2');
        return c.json([aRecipe({ id: 'r-1' })]);
      }
      return c.json(cursor === 'page-2' ? [aRecipe({ id: 'r-2' })] : []);
    });

    const res = await siteOver(api).request('/sitemap.xml', {
      headers: { cookie: SESSION_COOKIE },
    });
    const xml = await res.text();

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/xml');
    expect(xml).toContain(`<loc>${ORIGIN}/recettes/r-1</loc>`);
    expect(xml).toContain(`<loc>${ORIGIN}/recettes/r-2</loc>`);
    expect(cookies).toEqual([null, null]);
  });

  it('répond 503 sans plan partiel quand le catalogue ne se lit pas', async () => {
    const failing = new Hono().get('/api/recipes', (c) => c.json({ status: 500 }, 500));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const res = await siteOver(failing).request('/sitemap.xml');

    expect(res.status).toBe(503);
  });
});

describe('site — robots.txt', () => {
  it('ouvre le site aux robots et annonce le plan du site de l’origine publique', async () => {
    const res = await siteOver(new Hono()).request('/robots.txt');

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/plain');
    expect(await res.text()).toBe(`User-agent: *\nAllow: /\n\nSitemap: ${ORIGIN}/sitemap.xml\n`);
  });
});
