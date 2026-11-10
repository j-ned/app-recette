import { readFileSync } from 'node:fs';
import { assert, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { restoreApiPath } from './api-request.js';

const ORIGIN = 'https://recetteflix.nedellec-julien.fr';
const PHOTO_PATH = 'recipes/00000000-0000-4000-8000-000000000042.webp';

const VercelConfigSchema = z.object({
  rewrites: z.array(z.object({ source: z.string(), destination: z.string() })),
  headers: z.array(
    z.object({
      source: z.string(),
      headers: z.array(z.object({ key: z.string(), value: z.string() })),
    }),
  ),
});

const config = VercelConfigSchema.parse(
  JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8')),
);

/** Les règles d'en-têtes n'emploient que des groupes d'expression régulière, sans paramètre nommé. */
const matchesHeaderSource = (source: string, path: string): boolean => {
  assert(!/\/:[a-z]/i.test(source), `motif d’en-têtes non pris en charge : ${source}`);
  return new RegExp(`^${source}$`).test(path);
};

const photoRewriteIndex = () =>
  config.rewrites.findIndex((rule) => rule.source === '/photos/:path*');

describe('vercel.json — diffusion des photos par la fonction', () => {
  it('envoie /photos à la fonction avant le repli sur l’application', () => {
    const fallbackIndex = config.rewrites.findIndex((rule) => rule.destination === '/index.html');

    expect(photoRewriteIndex()).toBeGreaterThanOrEqual(0);
    expect(photoRewriteIndex()).toBeLessThan(fallbackIndex);
    expect(config.rewrites[photoRewriteIndex()]?.destination).toMatch(/^\/api(?:[/?]|$)/);
  });

  it.each([
    ['barres encodées', PHOTO_PATH.replaceAll('/', '%2F')],
    ['barres telles quelles', PHOTO_PATH],
  ])(
    'la fonction retrouve le chemin /photos demandé à partir de la réécriture (%s)',
    (_case, captured) => {
      const rule = config.rewrites[photoRewriteIndex()];
      assert(rule, 'aucune réécriture /photos/:path*');
      const rewritten = new Request(`${ORIGIN}${rule.destination.replace(/:path\*?/g, captured)}`);

      const url = new URL(restoreApiPath(rewritten).url);

      expect(url.pathname + url.search).toBe(`/photos/${PHOTO_PATH}`);
    },
  );

  it('garde l’API hors cache', () => {
    const cacheControls = config.headers
      .filter((rule) => matchesHeaderSource(rule.source, '/api/recipes'))
      .flatMap((rule) => rule.headers)
      .filter((header) => header.key.toLowerCase() === 'cache-control')
      .map((header) => header.value);

    expect(cacheControls).toEqual(['no-store']);
  });

  it('ne pose sur une photo aucun Cache-Control qui contredise le cache définitif de la fonction', () => {
    const cacheControls = config.headers
      .filter((rule) => matchesHeaderSource(rule.source, `/photos/${PHOTO_PATH}`))
      .flatMap((rule) => rule.headers)
      .filter((header) => header.key.toLowerCase() === 'cache-control')
      .map((header) => header.value);

    expect(
      cacheControls.filter(
        (value) => value !== 'public, max-age=31536000, s-maxage=31536000, immutable',
      ),
    ).toEqual([]);
  });
});

const R2_UPLOAD_HOST = 'https://4fa4d17032737c20927372c0811fa55e.eu.r2.cloudflarestorage.com';
const R2_HOST_SHAPE = /^https:\/\/[0-9a-f]{32}(?:\.eu)?\.r2\.cloudflarestorage\.com$/;

const headerValuesAt = (path: string, key: string): string[] =>
  config.headers
    .filter((rule) => matchesHeaderSource(rule.source, path))
    .flatMap((rule) => rule.headers)
    .filter((header) => header.key.toLowerCase() === key.toLowerCase())
    .map((header) => header.value);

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
