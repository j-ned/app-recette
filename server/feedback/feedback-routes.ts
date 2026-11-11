import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { CastVoteSchema } from '../../src/app/core/models/recipe-vote.model.js';
import type { AuthService } from '../auth/auth-service.js';
import { loadViewer, requireUser } from '../auth/session.js';
import { problem } from '../problem.js';
import type { RecipeStore } from '../store.js';
import { IdParamSchema, validate } from '../validate.js';
import type { VoteStore } from './vote-store.js';

interface FeedbackRoutesDeps {
  readonly auth: AuthService;
  readonly store: RecipeStore;
  readonly votes: VoteStore;
  readonly voteLimit: MiddlewareHandler;
}

const recipeNotFound = (c: Context) => problem(c, { title: 'Ressource introuvable', status: 404 });

export function feedbackRoutes({ auth, store, votes, voteLimit }: FeedbackRoutesDeps) {
  const signedIn = requireUser(auth);

  return new Hono()
    .get('/recipes/:id/votes', loadViewer(auth), validate('param', IdParamSchema), async (c) => {
      const { id } = c.req.valid('param');
      if (!(await store.getById(id))) return recipeNotFound(c);
      const { viewer } = c.var;
      // `mine` dépend du lecteur : aucune réponse ne doit être servie par un cache partagé.
      c.header('cache-control', 'no-store');
      return c.json(await votes.tally(id, viewer.kind === 'user' ? viewer.id : null));
    })
    .put(
      '/recipes/:id/vote',
      voteLimit,
      signedIn,
      validate('param', IdParamSchema),
      validate('json', CastVoteSchema),
      async (c) => {
        const { id } = c.req.valid('param');
        const { viewer } = c.var;
        if (!(await votes.cast(viewer.id, id, c.req.valid('json').value))) {
          return recipeNotFound(c);
        }
        return c.json(await votes.tally(id, viewer.id));
      },
    )
    .delete(
      '/recipes/:id/vote',
      voteLimit,
      signedIn,
      validate('param', IdParamSchema),
      async (c) => {
        const { id } = c.req.valid('param');
        const { viewer } = c.var;
        if (!(await store.getById(id))) return recipeNotFound(c);
        await votes.retract(viewer.id, id);
        return c.json(await votes.tally(id, viewer.id));
      },
    );
}
