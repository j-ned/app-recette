import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { MergeFavoritesSchema } from '../../src/app/core/models/favorite.model.js';
import type { AuthService } from '../auth/auth-service.js';
import { requireUser } from '../auth/session.js';
import { listScopeOf, readScopeOf } from '../moderation/read-scope.js';
import { problem } from '../problem.js';
import { IdParamSchema, validate } from '../validate.js';
import type { FavoriteStore } from './favorite-store.js';

interface FavoriteRoutesDeps {
  readonly auth: AuthService;
  readonly favorites: FavoriteStore;
  readonly writeLimit: MiddlewareHandler;
}

const notFound = (c: Context) => problem(c, { title: 'Ressource introuvable', status: 404 });

export function favoriteRoutes({ auth, favorites, writeLimit }: FavoriteRoutesDeps) {
  const signedIn = requireUser(auth);

  return new Hono()
    .get('/favorites', signedIn, async (c) =>
      c.json({ recipeIds: await favorites.list(c.var.viewer.id, listScopeOf(c.var.viewer)) }),
    )
    .put('/favorites/:id', writeLimit, signedIn, validate('param', IdParamSchema), async (c) =>
      (await favorites.add(c.var.viewer.id, c.req.valid('param').id, readScopeOf(c.var.viewer)))
        ? c.body(null, 204)
        : notFound(c),
    )
    .delete('/favorites/:id', writeLimit, signedIn, validate('param', IdParamSchema), async (c) => {
      await favorites.remove(c.var.viewer.id, c.req.valid('param').id);
      return c.body(null, 204);
    })
    .post(
      '/favorites/merge',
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
}
