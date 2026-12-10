import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { csrf } from 'hono/csrf';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import type { CreateRecipeInput } from '../src/app/core/models/recipe.model.js';
import { accessLog } from './access-log.js';
import { accountRoutes } from './account/account-routes.js';
import { adminRoutes } from './admin/admin-routes.js';
import { authRoutes } from './auth/auth-routes.js';
import type { AuthService } from './auth/auth-service.js';
import { favoriteRoutes } from './favorites/favorite-routes.js';
import type { FavoriteStore } from './favorites/favorite-store.js';
import type { CommentStore } from './feedback/comment-store.js';
import { feedbackRoutes } from './feedback/feedback-routes.js';
import { groupRoutes } from './groups/group-routes.js';
import { messageRoutes } from './messages/message-routes.js';
import type { MessageStore } from './messages/message-store.js';
import type { GroupStore } from './groups/group-store.js';
import type { VoteStore } from './feedback/vote-store.js';
import { moderationRoutes } from './moderation/moderation-routes.js';
import { recipeCopyRoutes } from './recipes/recipe-copy-routes.js';
import { recipeRoutes } from './recipes/recipe-routes.js';
import { visibilityRoutes } from './recipes/visibility-routes.js';
import type { RecipeStore } from './store.js';
import { loggable } from './error-log.js';
import type { PhotoLibrary } from './images/photo-library.js';
import { photoRoutes } from './images/photo-routes.js';
import { uploadRoutes } from './images/upload-routes.js';
import { problem } from './problem.js';
import { assignRequestId, requestIdOf } from './request-id.js';
import {
  RATE_LIMIT_WINDOWS,
  rateLimit,
  type ClientIpResolver,
  type Clock,
  type RateLimiter,
} from './rate-limit.js';
import {
  adminAudit,
  moderationAudit,
  recordOrReport,
  securityAudit,
  type SecurityLog,
} from './security-log.js';
import { CSP_REPORT_PATH, cspViolationOf } from './csp-reports.js';

export interface AppDeps {
  readonly store: RecipeStore;
  readonly importRecipe: (url: string) => Promise<CreateRecipeInput>;
  readonly allowedOrigins: readonly string[];
  readonly rateLimiter: RateLimiter;
  readonly clock: Clock;
  readonly clientIp: ClientIpResolver;
  readonly auth: AuthService;
  readonly favorites: FavoriteStore;
  readonly votes: VoteStore;
  readonly comments: CommentStore;
  readonly groups: GroupStore;
  readonly messages: MessageStore;
  readonly securityLog: SecurityLog;
  /** Rejette quand la base ne répond pas. */
  readonly ready: () => Promise<void>;
  /** Absent : R2 n'est pas configuré, l'envoi de photo est indisponible. */
  readonly photos?: PhotoLibrary | undefined;
}

const MINUTE_MS = RATE_LIMIT_WINDOWS.minute;
/** L'import déclenche une requête sortante : budget serré. */
const IMPORT_PER_MINUTE = 10;
const WRITES_PER_MINUTE = 60;
/** Tous budgets confondus : changer d'adresse IP ne multiplie pas ce qu'un compte peut écrire. */
const ACCOUNT_WRITES_PER_MINUTE = 120;
const READ_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);
/** Un changement de visibilité est rare : budget propre, qui borne aussi le sondage d'identifiants de groupe. */
const VISIBILITY_CHANGES_PER_MINUTE = 10;
const AUTH_ATTEMPTS_PER_MINUTE = 10;
const UPLOADS_PER_MINUTE = 20;
/** Un catalogue affiche des dizaines de photos ; le CDN sert les suivantes. Au-delà, c'est un balayage. */
const PHOTOS_PER_MINUTE = 600;
const VOTES_PER_MINUTE = 30;
const COMMENTS_PER_MINUTE = 5;
const ADMIN_REQUESTS_PER_MINUTE = 60;
const GROUP_CREATIONS_PER_MINUTE = 5;
const GROUP_INVITES_PER_MINUTE = 10;
/** Partagé par l'aperçu et l'adhésion : borne l'essai de jetons depuis une IP. */
const GROUP_JOINS_PER_MINUTE = 10;
/** Partagé par l'ouverture d'une conversation et l'envoi : borne aussi le sondage d'identifiants. */
const MESSAGES_PER_MINUTE = 30;

/** Une recette complète tient largement sous 64 Ko ; au-delà, c'est un abus. */
const MAX_BODY_BYTES = 64 * 1024;
/** Une page fautive émet quelques rapports ; au-delà, c'est du bruit ou un abus. */
const CSP_REPORTS_PER_MINUTE = 30;

function notFound(c: Context): Response {
  return problem(c, { title: 'Ressource introuvable', status: 404 });
}

export function createApp(deps: AppDeps) {
  const { store, allowedOrigins, photos } = deps;
  const app = new Hono();
  const limit = (bucket: string, perMinute: number) =>
    rateLimit({
      ...deps,
      limiter: deps.rateLimiter,
      bucket,
      limit: perMinute,
      windowMs: MINUTE_MS,
    });
  const writeLimit = limit('write', WRITES_PER_MINUTE);
  const authLimit = limit('auth', AUTH_ATTEMPTS_PER_MINUTE);
  const audit = securityAudit(deps.auth, deps.securityLog);
  const origins = [...allowedOrigins];
  const corsWithCredentials = cors({
    origin: origins,
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type'],
    credentials: true,
  });
  // Le cors de Hono émet Allow-Credentials même pour une origine qu'il refuse.
  const corsForAllowedOrigins: MiddlewareHandler = (c, next) =>
    origins.includes(c.req.header('origin') ?? '') ? corsWithCredentials(c, next) : next();

  app.use('*', assignRequestId);
  app.use('*', accessLog(deps.clock));
  app.use('*', secureHeaders());
  app.use('*', corsForAllowedOrigins);
  app.use('/api/*', csrf({ origin: origins }));
  app.use(
    '/api/*',
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c) => problem(c, { title: 'Corps de requête trop volumineux', status: 413 }),
    }),
  );

  const accountWriteLimit: MiddlewareHandler = async (c, next) => {
    if (READ_METHODS.has(c.req.method)) return next();
    const viewer = await deps.auth.getViewer(c.req.raw.headers);
    if (viewer.kind !== 'user') return next();
    return rateLimit({
      limiter: deps.rateLimiter,
      clock: deps.clock,
      clientIp: () => viewer.id,
      bucket: 'account-write',
      limit: ACCOUNT_WRITES_PER_MINUTE,
      windowMs: MINUTE_MS,
    })(c, next);
  };
  app.use('/api/*', accountWriteLimit);

  // Sonde de vie du conteneur : elle ne dépend de rien, sinon une base coupée le ferait redémarrer.
  app.get('/api/health', (c) => c.json({ status: 'ok' }));

  // Sonde de disponibilité, pour la surveillance externe.
  app.get('/api/health/ready', async (c) => {
    try {
      await deps.ready();
    } catch (error) {
      console.error('Base de données injoignable', {
        requestId: requestIdOf(c),
        error: loggable(error),
      });
      return problem(c, { title: 'Base de données injoignable', status: 503 });
    }
    return c.json({ status: 'ok' });
  });

  // Sans session ni origine vérifiable : le débit par visiteur borne ce qu'un tiers écrit au journal.
  app.post(CSP_REPORT_PATH, limit('csp-report', CSP_REPORTS_PER_MINUTE), async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      return problem(c, { title: 'Requête invalide', status: 400 });
    }
    const violation = cspViolationOf(body);
    if (violation === null) return problem(c, { title: 'Requête invalide', status: 400 });
    recordOrReport(deps.securityLog, violation);
    return c.body(null, 204);
  });

  // Chaque photo demandée lit la base et R2, sans session : le CDN absorbe l'usage normal.
  const photoLimit = limit('photo', PHOTOS_PER_MINUTE);
  const uncachedPhotoLimit: MiddlewareHandler = async (c, next) => {
    const refused = await photoLimit(c, next);
    // Un refus mis en cache par le CDN priverait de la photo tous les autres lecteurs.
    refused?.headers.set('cache-control', 'private, no-store');
    // Le compteur d'un lecteur n'a rien à faire dans une réponse que le CDN ressert aux autres.
    const served = refused ?? c.res;
    served.headers.delete('RateLimit-Limit');
    served.headers.delete('RateLimit-Remaining');
    return refused;
  };
  app.use('/photos/*', uncachedPhotoLimit);
  app.route('/photos', photoRoutes({ photos, store, auth: deps.auth }));

  app.route(
    '/api/auth',
    authRoutes(deps.auth, { clientIp: deps.clientIp, limit, authLimit, writeLimit }, audit),
  );

  app.route(
    '/api',
    recipeRoutes({ ...deps, importLimit: limit('import', IMPORT_PER_MINUTE), writeLimit }),
  );

  // Un seul seau : les deux routes sondent un identifiant de groupe, deux seaux doubleraient le débit.
  const visibilityLimit = limit('recipe-visibility', VISIBILITY_CHANGES_PER_MINUTE);
  app.route('/api', visibilityRoutes({ ...deps, visibilityLimit }));
  app.route('/api', recipeCopyRoutes({ ...deps, visibilityLimit }));

  app.route(
    '/api/uploads',
    uploadRoutes({
      auth: deps.auth,
      photos: deps.photos,
      uploadLimit: limit('upload', UPLOADS_PER_MINUTE),
    }),
  );

  app.route('/api/me', accountRoutes({ ...deps, authLimit, writeLimit, audit: audit.audit }));

  app.route('/api/me', favoriteRoutes({ ...deps, writeLimit }));

  app.route(
    '/api',
    feedbackRoutes({
      ...deps,
      voteLimit: limit('vote', VOTES_PER_MINUTE),
      commentLimit: limit('comment', COMMENTS_PER_MINUTE),
      writeLimit,
    }),
  );

  app.route(
    '/api',
    groupRoutes({
      ...deps,
      groupCreateLimit: limit('group-create', GROUP_CREATIONS_PER_MINUTE),
      groupInviteLimit: limit('group-invite', GROUP_INVITES_PER_MINUTE),
      groupJoinLimit: limit('group-join', GROUP_JOINS_PER_MINUTE),
      writeLimit,
    }),
  );

  app.route(
    '/api',
    messageRoutes({ ...deps, messageLimit: limit('message', MESSAGES_PER_MINUTE), writeLimit }),
  );

  const adminLimit = limit('admin', ADMIN_REQUESTS_PER_MINUTE);
  app.route('/api/admin', adminRoutes({ ...deps, adminLimit, adminAudit: adminAudit(deps) }));
  app.route(
    '/api/admin',
    moderationRoutes({ ...deps, adminLimit, moderationAudit: moderationAudit(deps) }),
  );

  app.notFound(notFound);

  app.onError((error, c) => {
    if (error instanceof HTTPException) {
      return problem(c, { title: error.message || 'Requête refusée', status: error.status });
    }
    console.error('Erreur non gérée', {
      method: c.req.method,
      path: c.req.path,
      requestId: requestIdOf(c),
      error: loggable(error),
    });
    return problem(c, { title: 'Erreur interne', status: 500 });
  });

  return app;
}
