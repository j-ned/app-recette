import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { ADMIN_PAGE_SIZE } from '../../src/app/core/models/admin-account.model.js';
import {
  type HiddenContentPage,
  HiddenContentQuerySchema,
} from '../../src/app/core/models/moderation.model.js';
import {
  UpdateRecipeSchema,
  type UpdateRecipeInput,
} from '../../src/app/core/models/recipe.model.js';
import { type AccountId, AccountIdSchema } from '../admin/account-administration.js';
import type { AdminViewer, AuthService } from '../auth/auth-service.js';
import { requireAdmin } from '../auth/session.js';
import type { CommentStore } from '../feedback/comment-store.js';
import { toCommentView } from '../feedback/comment-view.js';
import type { PhotoLibrary } from '../images/photo-library.js';
import { problem } from '../problem.js';
import type { Clock } from '../rate-limit.js';
import { removeRecipe } from '../recipes/recipe-removal.js';
import { recipeView, type VoteCounter } from '../recipes/recipe-view.js';
import type { ModerationAudit } from '../security-log.js';
import type { RecipeStore } from '../store.js';
import { IdParamSchema, validate } from '../validate.js';
import { type HiddenEntry, mergeHiddenPage, toHiddenContentView } from './hidden-content.js';
import { decideModeratorEdit } from './moderation-decision.js';
import { type Hiding, UNRESTRICTED_SCOPE } from './read-scope.js';

interface ModerationDeps {
  readonly auth: AuthService;
  readonly clock: Clock;
  readonly store: RecipeStore;
  readonly comments: CommentStore;
  readonly votes: VoteCounter;
  readonly photos?: PhotoLibrary | undefined;
  readonly adminLimit: MiddlewareHandler;
  readonly moderationAudit: ModerationAudit;
}

type HidingRequest = Readonly<{ id: string; admin: AdminViewer; hiding: Hiding }>;

type EditRequest = Readonly<{ id: string; admin: AdminViewer; patch: UpdateRecipeInput }>;

const ownersOf = (entries: readonly HiddenEntry[]): readonly AccountId[] => [
  ...new Set(
    entries.flatMap((entry) =>
      entry.kind === 'recipe' && entry.recipe.ownerId !== null
        ? [AccountIdSchema.parse(entry.recipe.ownerId)]
        : [],
    ),
  ),
];

/** Ordre fixe : journal, débit, rôle, puis validation — un non-admin n'apprend rien de la forme attendue. */
export function moderationRoutes({
  auth,
  clock,
  store,
  comments,
  votes,
  photos,
  adminLimit,
  moderationAudit,
}: ModerationDeps) {
  const { administration } = auth;
  const adminOnly = requireAdmin(auth);
  const notFound = (c: Context) => problem(c, { title: 'Ressource introuvable', status: 404 });

  async function setRecipeHidden(c: Context, { id, admin, hiding }: HidingRequest) {
    const recipe = await store.setHidden(id, hiding);
    return recipe ? c.json(await recipeView(recipe, admin, votes)) : notFound(c);
  }

  async function setCommentHidden(c: Context, { id, admin, hiding }: HidingRequest) {
    const comment = await comments.setHidden(id, hiding);
    if (!comment) return notFound(c);
    const recipe = await store.getById(comment.recipeId, UNRESTRICTED_SCOPE);
    return c.json(toCommentView(comment, admin, recipe?.ownerId ?? null));
  }

  /** Existence, puis propriétaire, puis photo : un refus n'écrit rien. */
  async function editDemoRecipe(c: Context, { id, admin, patch }: EditRequest) {
    const decision = decideModeratorEdit(await store.getById(id, UNRESTRICTED_SCOPE));
    if (decision.kind === 'not-found') return notFound(c);
    if (decision.kind === 'owned') {
      return problem(c, {
        title: 'Recette d’un membre : seul son auteur la modifie',
        status: 403,
        code: 'OWNED_RECIPE',
      });
    }
    // Une photo hébergée appartiendrait au compte admin et partirait avec lui.
    const { imageUrl } = patch;
    if (
      imageUrl !== undefined &&
      imageUrl !== decision.recipe.imageUrl &&
      photos?.isHosted(imageUrl)
    ) {
      return problem(c, {
        title: 'Photo hébergée refusée pour une recette de démonstration',
        status: 422,
        code: 'HOSTED_PHOTO_UNSUPPORTED',
      });
    }
    const updated = await store.update(id, patch);
    return updated ? c.json(await recipeView(updated, admin, votes)) : notFound(c);
  }

  /** Lit `page × 20` lignes de chaque type : la page fusionnée ne peut venir que de ces lignes. */
  async function hiddenPage(page: number): Promise<HiddenContentPage> {
    const read = page * ADMIN_PAGE_SIZE;
    const [recipes, hiddenComments, recipeCount, commentCount] = await Promise.all([
      store.listHidden(read),
      comments.listHidden(read),
      store.countHidden(),
      comments.countHidden(),
    ]);
    const entries = mergeHiddenPage(recipes, hiddenComments, {
      offset: read - ADMIN_PAGE_SIZE,
      limit: ADMIN_PAGE_SIZE,
    });
    const ownerNames = await administration.namesOf(ownersOf(entries));
    return {
      items: entries.map((entry) => toHiddenContentView(entry, ownerNames)),
      total: recipeCount + commentCount,
      page,
      pageSize: ADMIN_PAGE_SIZE,
    };
  }

  return new Hono()
    .put(
      '/recipes/:id/hidden',
      moderationAudit('admin-recipe-hide'),
      adminLimit,
      adminOnly,
      validate('param', IdParamSchema),
      (c) =>
        setRecipeHidden(c, {
          id: c.req.valid('param').id,
          admin: c.var.admin,
          hiding: { at: new Date(clock.now()) },
        }),
    )
    .delete(
      '/recipes/:id/hidden',
      moderationAudit('admin-recipe-restore'),
      adminLimit,
      adminOnly,
      validate('param', IdParamSchema),
      (c) => setRecipeHidden(c, { id: c.req.valid('param').id, admin: c.var.admin, hiding: null }),
    )
    .put(
      '/comments/:id/hidden',
      moderationAudit('admin-comment-hide'),
      adminLimit,
      adminOnly,
      validate('param', IdParamSchema),
      (c) =>
        setCommentHidden(c, {
          id: c.req.valid('param').id,
          admin: c.var.admin,
          hiding: { at: new Date(clock.now()) },
        }),
    )
    .delete(
      '/comments/:id/hidden',
      moderationAudit('admin-comment-restore'),
      adminLimit,
      adminOnly,
      validate('param', IdParamSchema),
      (c) => setCommentHidden(c, { id: c.req.valid('param').id, admin: c.var.admin, hiding: null }),
    )
    .delete(
      '/recipes/:id',
      moderationAudit('admin-recipe-delete'),
      adminLimit,
      adminOnly,
      validate('param', IdParamSchema),
      async (c) => {
        const recipe = await store.getById(c.req.valid('param').id, UNRESTRICTED_SCOPE);
        return recipe && (await removeRecipe({ store, photos }, recipe))
          ? c.body(null, 204)
          : notFound(c);
      },
    )
    .delete(
      '/comments/:id',
      moderationAudit('admin-comment-delete'),
      adminLimit,
      adminOnly,
      validate('param', IdParamSchema),
      async (c) =>
        (await comments.remove(c.req.valid('param').id)) ? c.body(null, 204) : notFound(c),
    )
    .put(
      '/recipes/:id',
      moderationAudit('admin-recipe-edit'),
      adminLimit,
      adminOnly,
      validate('param', IdParamSchema),
      validate('json', UpdateRecipeSchema),
      (c) =>
        editDemoRecipe(c, {
          id: c.req.valid('param').id,
          admin: c.var.admin,
          patch: c.req.valid('json'),
        }),
    )
    .get(
      '/hidden',
      moderationAudit('admin-hidden-list'),
      adminLimit,
      adminOnly,
      validate('query', HiddenContentQuerySchema),
      async (c) => {
        const body = await hiddenPage(c.req.valid('query').page);
        c.header('cache-control', 'no-store');
        return c.json(body);
      },
    );
}
