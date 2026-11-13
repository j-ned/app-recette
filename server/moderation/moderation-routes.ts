import { Hono, type Context, type MiddlewareHandler } from 'hono';
import type { AdminViewer, AuthService } from '../auth/auth-service.js';
import { requireAdmin } from '../auth/session.js';
import type { CommentStore } from '../feedback/comment-store.js';
import { toCommentView } from '../feedback/comment-view.js';
import { problem } from '../problem.js';
import type { Clock } from '../rate-limit.js';
import { toRecipeView } from '../recipes/recipe-view.js';
import type { ModerationAudit } from '../security-log.js';
import type { RecipeStore } from '../store.js';
import { IdParamSchema, validate } from '../validate.js';
import { type Hiding, UNRESTRICTED_SCOPE } from './read-scope.js';

interface ModerationDeps {
  readonly auth: AuthService;
  readonly clock: Clock;
  readonly store: RecipeStore;
  readonly comments: CommentStore;
  readonly adminLimit: MiddlewareHandler;
  readonly moderationAudit: ModerationAudit;
}

type HidingRequest = Readonly<{ id: string; admin: AdminViewer; hiding: Hiding }>;

/** Ordre fixe : journal, débit, rôle, puis validation — un non-admin n'apprend rien de la forme attendue. */
export function moderationRoutes({
  auth,
  clock,
  store,
  comments,
  adminLimit,
  moderationAudit,
}: ModerationDeps) {
  const adminOnly = requireAdmin(auth);
  const notFound = (c: Context) => problem(c, { title: 'Ressource introuvable', status: 404 });

  async function setRecipeHidden(c: Context, { id, admin, hiding }: HidingRequest) {
    const recipe = await store.setHidden(id, hiding);
    return recipe ? c.json(toRecipeView(recipe, admin)) : notFound(c);
  }

  async function setCommentHidden(c: Context, { id, admin, hiding }: HidingRequest) {
    const comment = await comments.setHidden(id, hiding);
    if (!comment) return notFound(c);
    const recipe = await store.getById(comment.recipeId, UNRESTRICTED_SCOPE);
    return c.json(toCommentView(comment, admin, recipe?.ownerId ?? null));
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
    );
}
