import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { z } from 'zod';
import {
  NewRecipeRequestSchema,
  RecipeCategorySchema,
  UpdateRecipeSchema,
  type CreateRecipeInput,
  type RecipeContent,
} from '../../src/app/core/models/recipe.model.js';
import type { VisibleTo } from '../../src/app/core/models/recipe-visibility.model.js';
import type { AuthService, UserId } from '../auth/auth-service.js';
import { loadViewer, requireUser } from '../auth/session.js';
import { GroupIdSchema } from '../groups/group-store.js';
import type { PhotoLibrary } from '../images/photo-library.js';
import { photoRefused, withPhotoReleasedOnFailure } from '../images/photo-usage.js';
import { ImportAlreadyRunningError, ImportFailure, ImportSaturatedError } from '../errors.js';
import { oneImportPerAccount } from '../import/one-import-per-account.js';
import { listScopeOf, readScopeOf } from '../moderation/read-scope.js';
import { invalidCursor } from '../pagination/invalid-cursor.js';
import { decodeCursor, encodeCursor } from '../pagination/keyset-cursor.js';
import { problem } from '../problem.js';
import type { RecipeStore, StoredRecipe } from '../store.js';
import { IdParamSchema, validate } from '../validate.js';
import { groupUnavailable } from './group-unavailable.js';
import { recipeQuotaReached, recipeQuotaRefused } from './recipe-quota.js';
import { removeRecipe } from './recipe-removal.js';
import { recipeView, recipeViews, type VoteCounter } from './recipe-view.js';
import { writeAsAuthor } from './write-as-author.js';
import { fold } from '../../src/app/core/text/fold.js';

interface RecipeRoutesDeps {
  readonly auth: AuthService;
  readonly store: RecipeStore;
  readonly votes: VoteCounter;
  readonly importRecipe: (url: string) => Promise<CreateRecipeInput>;
  /** Absent : R2 n'est pas configuré, les photos restent des adresses externes. */
  readonly photos?: PhotoLibrary | undefined;
  readonly importLimit: MiddlewareHandler;
  readonly writeLimit: MiddlewareHandler;
}

/** Réponse à un import refusé ; toute autre erreur est relancée. */
function importRefused(c: Context, error: unknown): Response {
  if (error instanceof ImportAlreadyRunningError) {
    return problem(c, {
      title: 'Un import est déjà en cours',
      status: 429,
      code: 'IMPORT_ALREADY_RUNNING',
    });
  }
  if (error instanceof ImportSaturatedError) {
    return problem(c, { title: 'Trop d’imports en cours', status: 503, code: 'IMPORT_SATURATED' });
  }
  if (error instanceof ImportFailure) {
    return problem(c, { title: 'Import impossible', status: 422, detail: error.message });
  }
  throw error;
}

const ImportUrlSchema = z.object({
  url: z.url({ protocol: /^https?$/, error: 'URL http(s) attendue' }),
});

/** Recettes lues et rendues par requête : le catalogue entier se suit de curseur en curseur. */
const CATALOGUE_PAGE_MAX = 100;
/** Position de la page suivante ; absent de la réponse quand le catalogue est épuisé. */
const NEXT_CURSOR_HEADER = 'X-Next-Cursor';

const ListQuerySchema = z.object({
  q: z.string().trim().max(100).transform(fold).optional(),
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
    fold(recipe.title).includes(q) ||
    fold(recipe.synopsis).includes(q) ||
    recipe.ingredients.some((i) => fold(i.name).includes(q)) ||
    recipe.tags.some((t) => fold(t).includes(q))
  );
}

const notFound = (c: Context) => problem(c, { title: 'Ressource introuvable', status: 404 });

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

export function recipeRoutes({
  auth,
  store,
  votes,
  importRecipe,
  photos,
  importLimit,
  writeLimit,
}: RecipeRoutesDeps) {
  const signedIn = requireUser(auth);
  const withViewer = loadViewer(auth);
  const importFor = oneImportPerAccount(importRecipe);

  return new Hono()
    .post(
      '/recipes/import-url',
      importLimit,
      signedIn,
      validate('json', ImportUrlSchema),
      async (c) => {
        try {
          return c.json(await importFor(c.var.viewer.id, c.req.valid('json').url));
        } catch (error) {
          return importRefused(c, error);
        }
      },
    )
    .get('/recipes', withViewer, validate('query', ListQuerySchema), async (c) => {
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
    })
    .get('/recipes/:id', withViewer, validate('param', IdParamSchema), async (c) => {
      const { viewer } = c.var;
      c.header('cache-control', 'no-store');
      const recipe = await store.getById(c.req.valid('param').id, readScopeOf(viewer));
      return recipe ? c.json(await recipeView(recipe, viewer, votes)) : notFound(c);
    })
    .post('/recipes', writeLimit, signedIn, validate('json', NewRecipeRequestSchema), async (c) => {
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
    })
    .put(
      '/recipes/:id',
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
    )
    .delete('/recipes/:id', writeLimit, signedIn, validate('param', IdParamSchema), async (c) => {
      const { id } = c.req.valid('param');
      const { viewer } = c.var;
      return writeAsAuthor(c, store, { id, viewer }, async (current) =>
        (await removeRecipe({ store, photos }, current)) ? c.json({ id }) : notFound(c),
      );
    });
}
