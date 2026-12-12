import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Hono } from 'hono';
import { afterAll, afterEach, assert, beforeAll, describe, expect, it, vi } from 'vitest';
import { API_REQUEST_TIMEOUT_MS, withStaticSite } from './site.js';

const R2_UPLOAD_HOST = 'https://4fa4d17032737c20927372c0811fa55e.eu.r2.cloudflarestorage.com';
const PHOTO_PATH = '/photos/recipes/00000000-0000-4000-8000-000000000042.webp';
const HASHED_CHUNK = '/chunk-TJr6pGSw.js';
const INDEX = '<!doctype html><title>RecetteFlix</title>';

/** L'API réelle est testée ailleurs : ici, une API qui dit quelle route l'a reçue. */
const api = new Hono()
  .all('/api/*', (c) => c.json({ reached: c.req.path }))
  .get('/photos/*', (c) =>
    c.body('photo', 200, { 'cache-control': 'public, max-age=31536000, immutable' }),
  );

const OUTSIDE_SECRET = 'secret hors du build';

let parent: string;
let root: string;
let site: ReturnType<typeof withStaticSite>;

beforeAll(() => {
  parent = mkdtempSync(join(tmpdir(), 'recetteflix-site-'));
  root = join(parent, 'browser');
  mkdirSync(join(root, 'icons'), { recursive: true });
  writeFileSync(join(parent, 'secret.txt'), OUTSIDE_SECRET);
  writeFileSync(join(root, 'index.html'), INDEX);
  writeFileSync(join(root, 'chunk-TJr6pGSw.js'), 'export {};');
  writeFileSync(join(root, 'styles-GO2PSSBV.css'), 'body{}');
  writeFileSync(join(root, 'icons', 'sprite.0f54427efb82.svg'), '<svg/>');
  writeFileSync(join(root, 'favicon.ico'), 'ico');
  site = withStaticSite(api, {
    root,
    connectSources: [R2_UPLOAD_HOST],
    publicOrigin: 'https://recetteflix.example',
  });
});

afterAll(() => {
  rmSync(parent, { recursive: true, force: true });
});

const get = (path: string) => site.request(path);

describe('site — API et photos', () => {
  it('transmet une route de l’API avec son chemin', async () => {
    const res = await get('/api/recipes?limit=5');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ reached: '/api/recipes' });
  });

  it('garde l’API hors cache', async () => {
    expect((await get('/api/recipes')).headers.get('cache-control')).toBe('no-store');
  });

  it('transmet /photos à l’API sans contredire son cache définitif', async () => {
    const res = await get(PHOTO_PATH);

    expect(await res.text()).toBe('photo');
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
  });

  it('ne sert jamais l’application sous /api', async () => {
    const res = await withStaticSite(new Hono(), {
      root,
      connectSources: [],
      publicOrigin: 'https://recetteflix.example',
    }).request('/api/inconnue');

    expect(res.status).toBe(404);
    expect(await res.text()).not.toContain('RecetteFlix');
  });
});

describe('site — délai des requêtes d’API', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('répond 504 à une requête d’API qui dépasse le délai', async () => {
    vi.useFakeTimers();
    const stuck = new Hono().get('/api/lente', () => new Promise<Response>(() => undefined));
    const pending = withStaticSite(stuck, {
      root,
      connectSources: [],
      publicOrigin: 'https://recetteflix.example',
    }).request('/api/lente');

    await vi.advanceTimersByTimeAsync(API_REQUEST_TIMEOUT_MS);

    expect((await pending).status).toBe(504);
  });

  it('rend le 504 au format problem+json et journalise la route concernée', async () => {
    vi.useFakeTimers();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const stuck = new Hono().post('/api/lente', () => new Promise<Response>(() => undefined));
    const pending = withStaticSite(stuck, {
      root,
      connectSources: [],
      publicOrigin: 'https://recetteflix.example',
    }).request('/api/lente', {
      method: 'POST',
    });

    await vi.advanceTimersByTimeAsync(API_REQUEST_TIMEOUT_MS);
    const res = await pending;

    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(await res.json()).toEqual({
      type: 'about:blank',
      title: 'Délai de réponse dépassé',
      status: 504,
    });
    expect(logged).toHaveBeenCalledWith('Délai de requête d’API dépassé', {
      method: 'POST',
      path: '/api/lente',
    });
  });

  it('borne le délai à trente secondes', () => {
    expect(API_REQUEST_TIMEOUT_MS).toBe(30_000);
  });
});

describe('site — application et fichiers du build', () => {
  it.each(['/', '/compte/securite', '/groupes/42'])(
    'sert l’application, non mise en cache, sur %s',
    async (path) => {
      const res = await get(path);

      expect(res.status).toBe(200);
      expect(await res.text()).toBe(INDEX);
      expect(res.headers.get('cache-control')).toBe('no-cache');
    },
  );

  it.each([HASHED_CHUNK, '/styles-GO2PSSBV.css', '/icons/sprite.0f54427efb82.svg'])(
    'sert le fichier haché %s avec un cache définitif',
    async (path) => {
      const res = await get(path);

      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    },
  );

  it.each(['/chunk-AAAAAAAA.js', '/styles-AAAAAAAA.css', '/icons/sprite.000000000000.svg'])(
    'un fichier absent du build (%s) reçoit un 404 non mis en cache, pas l’application',
    async (path) => {
      const res = await get(path);

      expect(res.status).toBe(404);
      expect(res.headers.get('cache-control')).toBe('no-cache');
      expect(await res.text()).not.toContain('RecetteFlix');
    },
  );

  it.each(['/../secret.txt', '/..%2fsecret.txt', '/icons/..%2f..%2fsecret.txt'])(
    'ne sert aucun fichier hors du dossier du build (%s)',
    async (path) => {
      const res = await get(path);

      expect(await res.text()).not.toContain(OUTSIDE_SECRET);
    },
  );
});

describe('site — en-têtes de sécurité', () => {
  it.each(['/', HASHED_CHUNK, '/favicon.ico'])(
    'pose les en-têtes de sécurité sur %s',
    async (path) => {
      const { headers } = await get(path);

      expect(headers.get('strict-transport-security')).toBe('max-age=63072000; includeSubDomains');
      expect(headers.get('x-content-type-options')).toBe('nosniff');
      expect(headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
      expect(headers.get('permissions-policy')).toBe('camera=(), microphone=(), geolocation=()');
    },
  );

  const cspDirectives = async (): Promise<ReadonlyMap<string, readonly string[]>> => {
    const { headers } = await get('/');
    expect(headers.get('content-security-policy-report-only')).toBeNull();
    const policy = headers.get('content-security-policy');
    assert(policy !== null, 'politique appliquée attendue sur /');
    const entries = policy
      .split(';')
      .map((directive) => directive.trim().split(/\s+/))
      .filter((tokens) => tokens[0] !== undefined && tokens[0] !== '')
      .map(([name = '', ...values]) => [name, values] as const);
    const directives = new Map(entries);
    assert(directives.size === entries.length, 'directive répétée dans la politique');
    return directives;
  };

  it('n’autorise l’envoi qu’à l’application et aux hôtes déclarés', async () => {
    expect((await cspDirectives()).get('connect-src')).toEqual(["'self'", R2_UPLOAD_HOST]);
  });

  it('garde les autres directives', async () => {
    const others = Object.fromEntries(
      [...(await cspDirectives())].filter(([name]) => name !== 'connect-src'),
    );

    expect(others).toEqual({
      'default-src': ["'self'"],
      'script-src': ["'self'"],
      'style-src': ["'self'", "'unsafe-inline'"],
      'img-src': ["'self'", 'data:', 'blob:', 'https:'],
      'font-src': ["'self'"],
      'frame-ancestors': ["'none'"],
      'base-uri': ["'self'"],
      'form-action': ["'self'"],
      'report-uri': ['/api/csp-reports'],
    });
  });
});
