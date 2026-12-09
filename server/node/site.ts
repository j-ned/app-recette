import { serveStatic } from '@hono/node-server/serve-static';
import { type Context, Hono, type MiddlewareHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { timeout } from 'hono/timeout';
import { CSP_REPORT_PATH } from '../csp-reports.js';
import { problem } from '../problem.js';

/**
 * Durée maximale d'une requête d'API. La réponse 504 libère le client, mais le travail en cours
 * n'est pas interrompu : la barrière d'effacement de compte doit rester plus longue.
 */
export const API_REQUEST_TIMEOUT_MS = 30_000;

const IMMUTABLE = 'public, max-age=31536000, immutable';
/** Nom de fichier du build portant une empreinte de contenu : jamais réécrit sous le même nom. */
const HASHED_ASSET = /[.-][0-9a-zA-Z_-]{8,}\.(?:js|css|woff2|svg)$/;
const HAS_EXTENSION = /\.[a-zA-Z0-9]+$/;

export interface StaticSiteOptions {
  /** Dossier de la sortie `ng build` (`dist/app-recette/browser`). */
  readonly root: string;
  /** Hôtes joignables par le navigateur en plus de l'application (point d'accès S3 de R2). */
  readonly connectSources: readonly string[];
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

const notFound = (c: Context<SiteEnv>) =>
  c.text('Introuvable', 404, { 'cache-control': 'no-cache' });

/**
 * Sert l'API, les photos et le build Angular depuis un seul processus : `/api` et `/photos` vont
 * à l'API, un fichier du build est servi tel quel, un lien profond reçoit l'application.
 */
export function withStaticSite(api: FetchHandler, { root, connectSources }: StaticSiteOptions) {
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
  app.get('*', async (c, next) => {
    if (HAS_EXTENSION.test(c.req.path)) return notFound(c);
    return (await application(c, next)) ?? notFound(c);
  });
  app.notFound(notFound);
  return app;
}
