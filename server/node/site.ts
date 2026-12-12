import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { serveStatic } from '@hono/node-server/serve-static';
import { type Context, Hono, type MiddlewareHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { timeout } from 'hono/timeout';
import { CSP_REPORT_PATH } from '../csp-reports.js';
import { problem } from '../problem.js';
import { type Recipe, RecipeSchema } from '../../src/app/core/models/recipe.model.js';
import { recipeHead, sitemapXml, withHead } from './share-preview.js';

/**
 * Durée maximale d'une requête d'API. La réponse 504 libère le client, mais le travail en cours
 * n'est pas interrompu : la barrière d'effacement de compte doit rester plus longue.
 */
export const API_REQUEST_TIMEOUT_MS = 30_000;

/** Attente maximale de la recette d'un aperçu : au-delà, la page générique part sans elle. */
export const SHARE_PREVIEW_TIMEOUT_MS = 2000;
/** Garde-fou du plan du site : 50 pages de 100 recettes. */
const SITEMAP_MAX_PAGES = 50;
const NEXT_CURSOR_HEADER = 'x-next-cursor';
const SitemapRecipesSchema = RecipeSchema.pick({
  id: true,
  createdAt: true,
  visibility: true,
}).array();

const IMMUTABLE = 'public, max-age=31536000, immutable';
/** Nom de fichier du build portant une empreinte de contenu : jamais réécrit sous le même nom. */
const HASHED_ASSET = /[.-][0-9a-zA-Z_-]{8,}\.(?:js|css|woff2|svg)$/;
const HAS_EXTENSION = /\.[a-zA-Z0-9]+$/;

export interface StaticSiteOptions {
  /** Dossier de la sortie `ng build` (`dist/app-recette/browser`). */
  readonly root: string;
  /** Hôtes joignables par le navigateur en plus de l'application (point d'accès S3 de R2). */
  readonly connectSources: readonly string[];
  /** Origine publique du site (`https://…`), pour les adresses absolues des aperçus. */
  readonly publicOrigin: string;
}

/** Liaisons du serveur Node (`incoming`, `outgoing`), à transmettre telles quelles à l'API. */
interface SiteEnv {
  readonly Bindings: object;
}

interface FetchHandler {
  readonly fetch: (request: Request, env?: object) => Response | Promise<Response>;
}

function contentSecurityPolicy(connectSources: readonly string[]): string {
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    ["connect-src 'self'", ...connectSources].join(' '),
    "font-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    `report-uri ${CSP_REPORT_PATH}`,
  ].join('; ');
}

/** Pose les en-têtes que la réponse n'a pas déjà choisis (l'API a les siens). */
function defaultHeaders(headers: Readonly<Record<string, string>>): MiddlewareHandler<SiteEnv> {
  return async (c, next) => {
    await next();
    for (const [name, value] of Object.entries(headers)) {
      if (!c.res.headers.has(name)) c.res.headers.set(name, value);
    }
  };
}

/** Fichier haché : cache définitif ; tout le reste (application, favicon) est revalidé. */
const buildCache: MiddlewareHandler<SiteEnv> = async (c, next) => {
  await next();
  if (c.res.status !== 200 || c.res.headers.has('cache-control')) return;
  c.res.headers.set('cache-control', HASHED_ASSET.test(c.req.path) ? IMMUTABLE : 'no-cache');
};

/** Même format d'erreur que le reste de l'API, et une trace : sans elle un délai dépassé reste invisible. */
function apiTimedOut(c: Context<SiteEnv>): HTTPException {
  console.error('Délai de requête d’API dépassé', { method: c.req.method, path: c.req.path });
  return new HTTPException(504, {
    res: problem(c, { title: 'Délai de réponse dépassé', status: 504 }),
  });
}

const TIMED_OUT = Symbol('délai dépassé');

/** Course contre un délai, minuteur libéré dans tous les cas. */
async function within<T>(ms: number, work: Promise<T>): Promise<T | typeof TIMED_OUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = setTimeout(() => {
      resolve(TIMED_OUT);
    }, ms);
  });
  try {
    return await Promise.race([work, timedOut]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Lecture de l'API comme un visiteur anonyme : ni cookie ni en-tête du visiteur ne passent,
 * l'aperçu public ne peut donc jamais montrer ce que seul le visiteur connecté a le droit de lire.
 */
async function readAnonymously(
  api: FetchHandler,
  c: Context<SiteEnv>,
  path: string,
  ms: number,
): Promise<{ readonly body: unknown; readonly next: string | null } | null> {
  const read = async () => {
    const res = await api.fetch(new Request(new URL(path, c.req.url)), c.env);
    if (!res.ok) return null;
    return { body: (await res.json()) as unknown, next: res.headers.get(NEXT_CURSOR_HEADER) };
  };
  try {
    const result = await within(ms, read());
    if (result === TIMED_OUT) {
      console.warn('Lecture anonyme de l’API trop lente', { path });
      return null;
    }
    return result;
  } catch (error) {
    console.error('Lecture anonyme de l’API impossible', {
      path,
      message: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

/** La recette, seulement si l'API la sert à un anonyme et qu'elle se déclare publique. */
async function publicRecipe(api: FetchHandler, c: Context<SiteEnv>, id: string) {
  const read = await readAnonymously(
    api,
    c,
    `/api/recipes/${encodeURIComponent(id)}`,
    SHARE_PREVIEW_TIMEOUT_MS,
  );
  const parsed = RecipeSchema.safeParse(read?.body);
  return parsed.success && parsed.data.visibility.kind === 'public' ? parsed.data : null;
}

/** Toutes les recettes publiques, page par page ; `null` si une page ne se lit pas. */
async function publicCatalogue(api: FetchHandler, c: Context<SiteEnv>) {
  const recipes: Pick<Recipe, 'id' | 'createdAt'>[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < SITEMAP_MAX_PAGES; page++) {
    const query = cursor === null ? '' : `&cursor=${encodeURIComponent(cursor)}`;
    const read = await readAnonymously(
      api,
      c,
      `/api/recipes?limit=100${query}`,
      API_REQUEST_TIMEOUT_MS,
    );
    const parsed = SitemapRecipesSchema.safeParse(read?.body);
    if (!read || !parsed.success) return null;
    recipes.push(...parsed.data.filter((r) => r.visibility.kind === 'public'));
    cursor = read.next;
    if (cursor === null) return recipes;
  }
  console.warn('Plan du site tronqué', { pages: SITEMAP_MAX_PAGES });
  return recipes;
}

/**
 * Page d'une recette publique avec ses balises d'aperçu ; sinon la main passe au service ordinaire
 * de l'application. La page du build est lue une fois : elle ne change pas pendant la vie du processus.
 */
function recipePreviewPage(
  api: FetchHandler,
  root: string,
  publicOrigin: string,
): MiddlewareHandler<SiteEnv> {
  let indexHtml: Promise<string> | undefined;
  return async (c, next) => {
    const id = c.req.param('id');
    if (id === undefined || id === 'nouvelle') return next();
    const recipe = await publicRecipe(api, c, id);
    if (!recipe) return next();
    indexHtml ??= readFile(join(root, 'index.html'), 'utf8');
    let page: string;
    try {
      page = await indexHtml;
    } catch (error) {
      // Relu à la requête suivante ; d'ici là, le service ordinaire de l'application répond.
      indexHtml = undefined;
      console.error('Page de l’application illisible pour l’aperçu', {
        message: error instanceof Error ? error.message : String(error),
      });
      return next();
    }
    return c.html(withHead(page, recipeHead(recipe, publicOrigin)), 200, {
      'cache-control': 'no-cache',
    });
  };
}

const notFound = (c: Context<SiteEnv>) =>
  c.text('Introuvable', 404, { 'cache-control': 'no-cache' });

/**
 * Sert l'API, les photos et le build Angular depuis un seul processus : `/api` et `/photos` vont
 * à l'API, un fichier du build est servi tel quel, un lien profond reçoit l'application.
 */
export function withStaticSite(
  api: FetchHandler,
  { root, connectSources, publicOrigin }: StaticSiteOptions,
) {
  const forward = (c: Context<SiteEnv>) => api.fetch(c.req.raw, c.env);
  const app = new Hono<SiteEnv>();
  app.use(
    '*',
    defaultHeaders({
      'strict-transport-security': 'max-age=63072000; includeSubDomains',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
      'permissions-policy': 'camera=(), microphone=(), geolocation=()',
      'content-security-policy': contentSecurityPolicy(connectSources),
    }),
  );
  app.use('/api/*', timeout(API_REQUEST_TIMEOUT_MS, apiTimedOut));
  app.all('/api', forward);
  app.all('/api/*', async (c) => {
    const res = await forward(c);
    res.headers.set('cache-control', 'no-store');
    return res;
  });
  app.all('/photos', forward);
  app.all('/photos/*', forward);
  const application = serveStatic({ root, path: 'index.html' });
  app.use('*', buildCache);
  app.use('*', serveStatic({ root }));
  app.get('/recettes/:id', recipePreviewPage(api, root, publicOrigin));
  app.get('/robots.txt', (c) =>
    c.text(`User-agent: *\nAllow: /\n\nSitemap: ${publicOrigin}/sitemap.xml\n`, 200, {
      'cache-control': 'public, max-age=3600',
    }),
  );
  app.get('/sitemap.xml', async (c) => {
    const recipes = await publicCatalogue(api, c);
    if (!recipes) return c.text('Plan du site indisponible', 503, { 'cache-control': 'no-store' });
    return c.body(sitemapXml(publicOrigin, recipes), 200, {
      'content-type': 'application/xml; charset=utf-8',
      'cache-control': 'public, max-age=3600',
    });
  });
  app.get('*', async (c, next) => {
    if (HAS_EXTENSION.test(c.req.path)) return notFound(c);
    return (await application(c, next)) ?? notFound(c);
  });
  app.notFound(notFound);
  return app;
}
