import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { VisibleToSchema } from '../../src/app/core/models/recipe-visibility.model.js';
import type { AuthService, Viewer } from '../auth/auth-service.js';
import { requireUser } from '../auth/session.js';
import { GroupIdSchema } from '../groups/group-store.js';
import { problem } from '../problem.js';
import type { RecipeStore, ReservationOutcome } from '../store.js';
import { IdParamSchema, validate } from '../validate.js';
import { groupUnavailable } from './group-unavailable.js';
import { toRecipeView } from './recipe-view.js';
import { writeAsAuthor } from './write-as-author.js';

interface VisibilityRoutesDeps {
  readonly auth: AuthService;
  readonly store: RecipeStore;
  readonly visibilityLimit: MiddlewareHandler;
}

/** La recette a disparu entre la lecture d'autorisation et l'écriture. */
const notFound = (c: Context) => problem(c, { title: 'Ressource introuvable', status: 404 });

const notPrivate = (c: Context) =>
  problem(c, {
    title: 'Seule une recette privée peut être réservée à un groupe',
    status: 409,
    code: 'RECIPE_NOT_PRIVATE',
  });

function reservationResponse(c: Context, outcome: ReservationOutcome, viewer: Viewer): Response {
  switch (outcome.kind) {
    case 'reserved':
      return c.json(toRecipeView(outcome.recipe, viewer));
    case 'not-private':
      return notPrivate(c);
    case 'group-unavailable':
      return groupUnavailable(c);
    case 'not-found':
      return notFound(c);
  }
}

/** Publier est définitif : aucune cible ne ramène une recette publique vers un groupe. */
export function visibilityRoutes({ auth, store, visibilityLimit }: VisibilityRoutesDeps) {
  return new Hono().put(
    '/recipes/:id/visibility',
    visibilityLimit,
    requireUser(auth),
    validate('param', IdParamSchema),
    validate('json', VisibleToSchema),
    async (c) => {
      const { id } = c.req.valid('param');
      const target = c.req.valid('json');
      const { viewer } = c.var;
      return writeAsAuthor(c, store, { id, viewer }, async () => {
        switch (target.kind) {
          case 'public': {
            const published = await store.publish(id, viewer.id);
            return published ? c.json(toRecipeView(published, viewer)) : notFound(c);
          }
          case 'group':
            return reservationResponse(
              c,
              await store.reserveForGroup(id, viewer.id, GroupIdSchema.parse(target.groupId)),
              viewer,
            );
        }
      });
    },
  );
}
