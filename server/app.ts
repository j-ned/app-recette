import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { csrf } from 'hono/csrf';
import { HTTPException } from 'hono/http-exception';
import { secureHeaders } from 'hono/secure-headers';
import { z } from 'zod';
import {
  NewRecipeRequestSchema,
  RecipeCategorySchema,
  UpdateRecipeSchema,
  type CreateRecipeInput,
  type RecipeContent,
} from '../src/app/core/models/recipe.model.js';
import type { VisibleTo } from '../src/app/core/models/recipe-visibility.model.js';
import { MergeFavoritesSchema } from '../src/app/core/models/favorite.model.js';
import { accessLog } from './access-log.js';
import { accountRoutes } from './account/account-routes.js';
import { adminRoutes } from './admin/admin-routes.js';
import { authRoutes } from './auth/auth-routes.js';
import type { AuthService, UserId } from './auth/auth-service.js';
import { loadViewer, requireUser } from './auth/session.js';
import type { FavoriteStore } from './favorites/favorite-store.js';
import type { CommentStore } from './feedback/comment-store.js';
import { feedbackRoutes } from './feedback/feedback-routes.js';
import { groupRoutes } from './groups/group-routes.js';
import { messageRoutes } from './messages/message-routes.js';
import type { MessageStore } from './messages/message-store.js';
import { GroupIdSchema, type GroupStore } from './groups/group-store.js';
import type { VoteStore } from './feedback/vote-store.js';
import { moderationRoutes } from './moderation/moderation-routes.js';
import { listScopeOf, readScopeOf } from './moderation/read-scope.js';
import { groupUnavailable } from './recipes/group-unavailable.js';
import { recipeQuotaReached, recipeQuotaRefused } from './recipes/recipe-quota.js';
import { recipeCopyRoutes } from './recipes/recipe-copy-routes.js';
import { removeRecipe } from './recipes/recipe-removal.js';
import { recipeView, recipeViews } from './recipes/recipe-view.js';
import { visibilityRoutes } from './recipes/visibility-routes.js';
import { writeAsAuthor } from './recipes/write-as-author.js';
import type { RecipeStore, StoredRecipe } from './store.js';
import { loggable } from './error-log.js';
import type { PhotoLibrary } from './images/photo-library.js';
import { photoRoutes } from './images/photo-routes.js';
import { photoRefused, withPhotoReleasedOnFailure } from './images/photo-usage.js';
import { uploadRoutes } from './images/upload-routes.js';
import { ImportFailure } from './importer.js';
import { invalidCursor } from './pagination/invalid-cursor.js';
import { decodeCursor, encodeCursor } from './pagination/keyset-cursor.js';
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
import { IdParamSchema, validate } from './validate.js';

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

const ImportUrlSchema = z.object({
  url: z.url({ protocol: /^https?$/, error: 'URL http(s) attendue' }),
});

/** Recettes lues et rendues par requête : le catalogue entier se suit de curseur en curseur. */
const CATALOGUE_PAGE_MAX = 100;
/** Position de la page suivante ; absent de la réponse quand le catalogue est épuisé. */
const NEXT_CURSOR_HEADER = 'X-Next-Cursor';

const ListQuerySchema = z.object({
  q: z.string().trim().toLowerCase().max(100).optional(),
  category: RecipeCategorySchema.optional(),
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(CATALOGUE_PAGE_MAX).default(CATALOGUE_PAGE_MAX),
});

type ListQuery = z.infer<typeof ListQuerySchema>;

function matchesQuery(
  recipe: RecipeContent,
  { q, category }: Pick<ListQuery, 'q' | 'category'>,
): boolean {
  if (category && recipe.category !== category) return false;
  if (!q) return true;
  return (
    recipe.title.toLowerCase().includes(q) ||
    recipe.synopsis.toLowerCase().includes(q) ||
    recipe.ingredients.some((i) => i.name.toLowerCase().includes(q)) ||
    recipe.tags.some((t) => t.toLowerCase().includes(q))
  );
}

function notFound(c: Context): Response {
  return problem(c, { title: 'Ressource introuvable', status: 404 });
}

/** `null` : le groupe visé n'accueille pas cette recette, rien n'est créé. */
function createVisibleTo(
  store: RecipeStore,
  content: CreateRecipeInput,
  ownerId: UserId,
  visibleTo: VisibleTo,
): Promise<StoredRecipe | null> {
  switch (visibleTo.kind) {
    case 'public':
      return store.create(content, ownerId);
    case 'group':
      return store.createInGroup(content, ownerId, GroupIdSchema.parse(visibleTo.groupId));
  }
}

export function createApp(deps: AppDeps) {
  const { store, favorites, votes, importRecipe, allowedOrigins, photos } = deps;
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
  const signedIn = requireUser(deps.auth);
  const withViewer = loadViewer(deps.auth);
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

  app.post(
    '/api/recipes/import-url',
    limit('import', IMPORT_PER_MINUTE),
    signedIn,
    validate('json', ImportUrlSchema),
    async (c) => {
      try {
        return c.json(await importRecipe(c.req.valid('json').url));
      } catch (error) {
        if (error instanceof ImportFailure) {
          return problem(c, { title: 'Import impossible', status: 422, detail: error.message });
        }
        throw error;
      }
    },
  );

  app.get('/api/recipes', withViewer, validate('query', ListQuerySchema), async (c) => {
    const query = c.req.valid('query');
    const { viewer } = c.var;
    // La réponse dépend du rôle et de l'auteur : aucun cache partagé ne doit la servir.
    c.header('cache-control', 'no-store');
    const after = query.cursor === undefined ? null : decodeCursor(query.cursor);
    if (query.cursor !== undefined && after === null) return invalidCursor(c);
    const page = await store.page({ after, limit: query.limit }, listScopeOf(viewer));
    if (page.next !== null) c.header(NEXT_CURSOR_HEADER, encodeCursor(page.next));
    // Le filtre s'applique à la page lue : elle peut être plus courte que `limit`, suite annoncée.
    const matching = page.items.filter((r) => matchesQuery(r, query));
    return c.json(await recipeViews(matching, viewer, votes));
  });

  app.get('/api/recipes/:id', withViewer, validate('param', IdParamSchema), async (c) => {
    const { viewer } = c.var;
    c.header('cache-control', 'no-store');
    const recipe = await store.getById(c.req.valid('param').id, readScopeOf(viewer));
    return recipe ? c.json(await recipeView(recipe, viewer, votes)) : notFound(c);
  });

  app.post(
    '/api/recipes',
    writeLimit,
    signedIn,
    validate('json', NewRecipeRequestSchema),
    async (c) => {
      const { viewer } = c.var;
      const { visibleTo, ...input } = c.req.valid('json');
      if (await recipeQuotaReached(store, viewer.id)) return recipeQuotaRefused(c);
      const record = (content: CreateRecipeInput) =>
        createVisibleTo(store, content, viewer.id, visibleTo);
      const created = async (recipe: StoredRecipe | null) =>
        recipe ? c.json(await recipeView(recipe, viewer, votes), 201) : groupUnavailable(c);
      if (!photos) return created(await record(input));
      const photo = await photos.attachImageUrl(viewer.id, 'recipe', input.imageUrl);
      switch (photo.kind) {
        case 'rejected':
          return photoRefused(c, photo.reason);
        case 'external':
          return created(await record(input));
        case 'attached':
          return created(
            await withPhotoReleasedOnFailure(photos, photo, () =>
              record({ ...input, imageUrl: photo.publicUrl }),
            ),
          );
      }
    },
  );

  app.put(
    '/api/recipes/:id',
    writeLimit,
    signedIn,
    validate('param', IdParamSchema),
    validate('json', UpdateRecipeSchema),
    async (c) => {
      const { id } = c.req.valid('param');
      const { viewer } = c.var;
      const patch = c.req.valid('json');
      return writeAsAuthor(c, store, { id, viewer }, async (current) => {
        const updatedView = async (updated: StoredRecipe | null) =>
          updated ? c.json(await recipeView(updated, viewer, votes)) : notFound(c);
        if (!photos || patch.imageUrl === undefined || patch.imageUrl === current.imageUrl) {
          return updatedView(await store.update(id, patch));
        }
        const photo = await photos.attachImageUrl(viewer.id, 'recipe', patch.imageUrl);
        if (photo.kind === 'rejected') {
          return photoRefused(c, photo.reason);
        }
        const updated =
          photo.kind === 'attached'
            ? await withPhotoReleasedOnFailure(photos, photo, () =>
                store.update(id, { ...patch, imageUrl: photo.publicUrl }),
              )
            : await store.update(id, patch);
        if (updated) await photos.discard(viewer.id, 'recipe', current.imageUrl);
        return updatedView(updated);
      });
    },
  );

  app.delete(
    '/api/recipes/:id',
    writeLimit,
    signedIn,
    validate('param', IdParamSchema),
    async (c) => {
      const { id } = c.req.valid('param');
      const { viewer } = c.var;
      return writeAsAuthor(c, store, { id, viewer }, async (current) =>
        (await removeRecipe(deps, current)) ? c.json({ id }) : notFound(c),
      );
    },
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

  app.get('/api/me/favorites', signedIn, async (c) =>
    c.json({ recipeIds: await favorites.list(c.var.viewer.id, listScopeOf(c.var.viewer)) }),
  );

  app.put(
    '/api/me/favorites/:id',
    writeLimit,
    signedIn,
    validate('param', IdParamSchema),
    async (c) =>
      (await favorites.add(c.var.viewer.id, c.req.valid('param').id, readScopeOf(c.var.viewer)))
        ? c.body(null, 204)
        : notFound(c),
  );

  app.delete(
    '/api/me/favorites/:id',
    writeLimit,
    signedIn,
    validate('param', IdParamSchema),
    async (c) => {
      await favorites.remove(c.var.viewer.id, c.req.valid('param').id);
      return c.body(null, 204);
    },
  );

  app.post(
    '/api/me/favorites/merge',
    writeLimit,
    signedIn,
    validate('json', MergeFavoritesSchema),
    async (c) =>
      c.json({
        recipeIds: await favorites.merge(
          c.var.viewer.id,
          c.req.valid('json').recipeIds,
          listScopeOf(c.var.viewer),
        ),
      }),
  );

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

export type AppType = ReturnType<typeof createApp>;
