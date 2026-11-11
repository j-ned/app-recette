import { readFileSync } from 'node:fs';
import { assert, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { restoreApiPath } from './api-request.js';

const ORIGIN = 'https://recetteflix.nedellec-julien.fr';
const PHOTO_PATH = 'recipes/00000000-0000-4000-8000-000000000042.webp';

const RouteSchema = z.union([
  z.strictObject({ handle: z.literal('filesystem') }),
  z.strictObject({
    src: z.string(),
    dest: z.string().optional(),
    status: z.number().int().optional(),
    headers: z.record(z.string(), z.string()).optional(),
    continue: z.literal(true).optional(),
    check: z.literal(true).optional(),
  }),
]);

const VercelConfigSchema = z.object({ routes: z.array(RouteSchema) });

const config = VercelConfigSchema.parse(
  JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8')),
);

const FUNCTION_PATH = '/api';
const HASHED_CHUNK = '/chunk-TJr6pGSw.js';

/** Ce que le déploiement contient : la sortie du build (noms relevés en production) et la fonction. */
const DEPLOYED: readonly string[] = [
  '/',
  '/index.html',
  '/main-UGIIP5SP.js',
  HASHED_CHUNK,
  '/styles-GO2PSSBV.css',
  '/icons/sprite.0f54427efb82.svg',
  FUNCTION_PATH,
];

interface Outcome {
  readonly status: number;
  /** Fichier ou destination servis ; `null` quand la réponse n'a pas de corps applicatif. */
  readonly served: string | null;
  readonly headers: ReadonlyMap<string, string>;
}

/**
 * Parcours des `routes` tel que Vercel le documente : motifs en expressions régulières ancrées,
 * en-têtes cumulés (le dernier écrit gagne), fichiers du déploiement servis à `handle: filesystem`,
 * et `check` qui n'applique une destination que si elle existe.
 */
const resolve = (path: string): Outcome => {
  const headers = new Map<string, string>();
  for (const route of config.routes) {
    if ('handle' in route) {
      if (DEPLOYED.includes(path)) return { status: 200, served: path, headers };
      continue;
    }
    const match = new RegExp(`^${route.src}$`).exec(path);
    if (match === null) continue;
    const target = route.dest?.replace(/\$(\d)/g, (_, index: string) => match[Number(index)] ?? '');
    if (
      route.check === true &&
      target !== undefined &&
      !DEPLOYED.includes(new URL(target, ORIGIN).pathname)
    ) {
      continue;
    }
    for (const [key, value] of Object.entries(route.headers ?? {})) {
      headers.set(key.toLowerCase(), value);
    }
    if (route.continue === true) continue;
    if (route.status !== undefined) return { status: route.status, served: null, headers };
    if (target !== undefined) return { status: 200, served: target, headers };
  }
  return { status: 404, served: null, headers };
};

const cacheControlAt = (path: string): string | undefined =>
  resolve(path).headers.get('cache-control');

describe('vercel.json — diffusion des photos par la fonction', () => {
  it('envoie /photos à la fonction et non à l’application', () => {
    expect(resolve(`/photos/${PHOTO_PATH}`).served).toMatch(/^\/api\?/);
  });

  it.each([
    ['barres encodées', PHOTO_PATH.replaceAll('/', '%2F')],
    ['barres telles quelles', PHOTO_PATH],
  ])(
    'la fonction retrouve le chemin /photos demandé à partir de la réécriture (%s)',
    (_case, captured) => {
      const { served } = resolve(`/photos/${captured}`);
      assert(served !== null, 'aucune route ne sert /photos');

      const url = new URL(restoreApiPath(new Request(`${ORIGIN}${served}`)).url);

      expect(url.pathname + url.search).toBe(`/photos/${PHOTO_PATH}`);
    },
  );

  it('garde l’API hors cache', () => {
    expect(cacheControlAt('/api/recipes')).toBe('no-store');
  });

  it('ne pose sur une photo aucun Cache-Control qui contredise le cache définitif de la fonction', () => {
    expect([undefined, 'public, max-age=31536000, s-maxage=31536000, immutable']).toContain(
      cacheControlAt(`/photos/${PHOTO_PATH}`),
    );
  });
});

describe('vercel.json — application et fichiers du build', () => {
  it('envoie une route de l’API à la fonction avec son chemin', () => {
    const { served } = resolve('/api/recipes');
    assert(served !== null, 'aucune route ne sert /api/recipes');

    expect(new URL(restoreApiPath(new Request(`${ORIGIN}${served}`)).url).pathname).toBe(
      '/api/recipes',
    );
  });

  it('sert l’application sur un lien profond', () => {
    expect(resolve('/compte/securite')).toMatchObject({ status: 200, served: '/index.html' });
  });

  it('sert un fichier haché du build avec un cache définitif', () => {
    expect(resolve(HASHED_CHUNK)).toMatchObject({ status: 200, served: HASHED_CHUNK });
    expect(cacheControlAt(HASHED_CHUNK)).toBe('public, max-age=31536000, immutable');
  });

  it.each(['/chunk-AAAAAAAA.js', '/styles-AAAAAAAA.css', '/icons/sprite.000000000000.svg'])(
    'un fichier haché absent du déploiement (%s) reçoit un 404 non mis en cache, pas l’application',
    (path) => {
      const outcome = resolve(path);

      expect(outcome).toMatchObject({ status: 404, served: null });
      expect(outcome.headers.get('cache-control')).toBe('no-cache');
    },
  );
});

const R2_UPLOAD_HOST = 'https://4fa4d17032737c20927372c0811fa55e.eu.r2.cloudflarestorage.com';
const R2_HOST_SHAPE = /^https:\/\/[0-9a-f]{32}(?:\.eu)?\.r2\.cloudflarestorage\.com$/;

const headerValuesAt = (path: string, key: string): string[] => {
  const value = resolve(path).headers.get(key.toLowerCase());
  return value === undefined ? [] : [value];
};

const cspDirectives = (): ReadonlyMap<string, readonly string[]> => {
  const [policy, ...others] = headerValuesAt('/', 'Content-Security-Policy-Report-Only');
  assert(policy !== undefined && others.length === 0, 'une seule politique attendue sur /');
  const entries = policy
    .split(';')
    .map((directive) => directive.trim().split(/\s+/))
    .filter((tokens) => tokens[0] !== undefined && tokens[0] !== '')
    .map(([name = '', ...values]) => [name, values] as const);
  const directives = new Map(entries);
  assert(directives.size === entries.length, 'directive répétée dans la politique');
  return directives;
};

describe('vercel.json — politique de sécurité du contenu', () => {
  it('reste en mode rapport, sans politique appliquée', () => {
    expect(headerValuesAt('/', 'Content-Security-Policy')).toEqual([]);
    expect(headerValuesAt('/', 'Content-Security-Policy-Report-Only')).toHaveLength(1);
  });

  it('n’autorise l’envoi qu’à l’application et au point d’accès R2 du compte', () => {
    expect(cspDirectives().get('connect-src')).toEqual(["'self'", R2_UPLOAD_HOST]);
  });

  it('ouvre connect-src à un seul hôte R2 nommé par l’identifiant du compte', () => {
    const hosts = (cspDirectives().get('connect-src') ?? []).filter(
      (source) => source !== "'self'",
    );

    expect(hosts.filter((host) => !R2_HOST_SHAPE.test(host))).toEqual([]);
    expect(hosts).toHaveLength(1);
  });

  it('n’emploie aucun joker de source', () => {
    const wildcards = [...cspDirectives().values()].flat().filter((source) => source.includes('*'));

    expect(wildcards).toEqual([]);
  });

  it('affiche les photos de l’application, l’aperçu local et les adresses externes', () => {
    expect([...(cspDirectives().get('img-src') ?? [])].sort()).toEqual(
      ["'self'", 'blob:', 'data:', 'https:'].sort(),
    );
  });

  it('garde les autres directives inchangées', () => {
    const others = Object.fromEntries(
      [...cspDirectives()].filter(([name]) => name !== 'connect-src' && name !== 'img-src'),
    );

    expect(others).toEqual({
      'default-src': ["'self'"],
      'script-src': ["'self'"],
      'style-src': ["'self'", "'unsafe-inline'"],
      'font-src': ["'self'"],
      'frame-ancestors': ["'none'"],
      'base-uri': ["'self'"],
      'form-action': ["'self'"],
    });
  });
});
