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
      cacheControls.filter((value) => value !== 'public, max-age=31536000, immutable'),
    ).toEqual([]);
  });
});
