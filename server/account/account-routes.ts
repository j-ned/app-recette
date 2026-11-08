import { Hono, type MiddlewareHandler } from 'hono';
import { SetPasswordSchema, type MyRecipes } from '../../src/app/core/models/account.model.js';
import type { AuthService } from '../auth/auth-service.js';
import { requireUser } from '../auth/session.js';
import { jsonBodyMatching } from '../json-body.js';
import { problem } from '../problem.js';
import { toRecipeView } from '../recipes/recipe-view.js';
import type { RecipeStore } from '../store.js';

const MY_RECIPES_LIMIT = 100;

interface AccountDeps {
  readonly auth: AuthService;
  readonly store: RecipeStore;
  readonly authLimit: MiddlewareHandler;
}

export function accountRoutes({ auth, store, authLimit }: AccountDeps) {
  return new Hono()
    .get('/recipes', requireUser(auth), async (c) => {
      const { viewer } = c.var;
      const owned = await store.listOwnedBy(viewer.id, MY_RECIPES_LIMIT + 1);
      return c.json({
        recipes: owned.slice(0, MY_RECIPES_LIMIT).map((recipe) => toRecipeView(recipe, viewer)),
        hasMore: owned.length > MY_RECIPES_LIMIT,
      } satisfies MyRecipes);
    })
    .post(
      '/password',
      authLimit,
      requireUser(auth),
      jsonBodyMatching(SetPasswordSchema),
      async (c) => {
        const outcome = await auth.setPassword(c.req.raw.headers, c.var.jsonBody.newPassword);
        switch (outcome) {
          case 'set':
            return c.body(null, 204);
          case 'already-set':
            return problem(c, {
              title: 'Mot de passe déjà défini',
              status: 400,
              code: 'PASSWORD_ALREADY_SET',
            });
          case 'reauth-required':
            return problem(c, {
              title: 'Reconnexion requise',
              status: 403,
              code: 'REAUTH_REQUIRED',
            });
        }
      },
    );
}
