import { Hono, type Context, type MiddlewareHandler } from 'hono';
import type { AdminViewer, AuthService } from '../auth/auth-service.js';
import { requireAdmin } from '../auth/session.js';
import { problem } from '../problem.js';
import type { Clock } from '../rate-limit.js';
import { toRecipeView } from '../recipes/recipe-view.js';
import type { ModerationAudit } from '../security-log.js';
import type { RecipeHiding, RecipeStore } from '../store.js';
import { IdParamSchema, validate } from '../validate.js';

interface ModerationDeps {
  readonly auth: AuthService;
  readonly clock: Clock;
  readonly store: RecipeStore;
  readonly adminLimit: MiddlewareHandler;
  readonly moderationAudit: ModerationAudit;
}

/** Ordre fixe : journal, débit, rôle, puis validation — un non-admin n'apprend rien de la forme attendue. */
export function moderationRoutes({
  auth,
  clock,
  store,
  adminLimit,
  moderationAudit,
}: ModerationDeps) {
  const adminOnly = requireAdmin(auth);

  async function setRecipeHidden(
    c: Context,
    {
      id,
      admin,
      hiding,
    }: { readonly id: string; readonly admin: AdminViewer; readonly hiding: RecipeHiding },
  ): Promise<Response> {
    const recipe = await store.setHidden(id, hiding);
    return recipe
      ? c.json(toRecipeView(recipe, admin))
      : problem(c, { title: 'Ressource introuvable', status: 404 });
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
    );
}
