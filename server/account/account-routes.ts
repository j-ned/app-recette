import { Hono } from 'hono';
import type { MyRecipes } from '../../src/app/core/models/account.model.js';
import type { AuthService } from '../auth/auth-service.js';
import { requireUser } from '../auth/session.js';
import { toRecipeView } from '../recipes/recipe-view.js';
import type { RecipeStore } from '../store.js';

const MY_RECIPES_LIMIT = 100;

interface AccountDeps {
  readonly auth: AuthService;
  readonly store: RecipeStore;
}

export function accountRoutes({ auth, store }: AccountDeps) {
  return new Hono().get('/recipes', requireUser(auth), async (c) => {
    const { viewer } = c.var;
    const owned = await store.listOwnedBy(viewer.id, MY_RECIPES_LIMIT + 1);
    return c.json({
      recipes: owned.slice(0, MY_RECIPES_LIMIT).map((recipe) => toRecipeView(recipe, viewer)),
      hasMore: owned.length > MY_RECIPES_LIMIT,
    } satisfies MyRecipes);
  });
}
