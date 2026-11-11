import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { CommentPageQuerySchema } from '../../src/app/core/models/recipe-comment.model.js';
import { CastVoteSchema } from '../../src/app/core/models/recipe-vote.model.js';
import type { AuthService } from '../auth/auth-service.js';
import { loadViewer, requireUser } from '../auth/session.js';
import { problem } from '../problem.js';
import type { RecipeStore } from '../store.js';
import { IdParamSchema, validate } from '../validate.js';
import { decodeCursor, encodeCursor } from './comment-cursor.js';
import type { CommentStore } from './comment-store.js';
import { toCommentView } from './comment-view.js';
import type { VoteStore } from './vote-store.js';

interface FeedbackRoutesDeps {
  readonly auth: AuthService;
  readonly store: RecipeStore;
  readonly votes: VoteStore;
  readonly comments: CommentStore;
  readonly voteLimit: MiddlewareHandler;
}

const recipeNotFound = (c: Context) => problem(c, { title: 'Ressource introuvable', status: 404 });

const invalidCursor = (c: Context) =>
  problem(c, {
    title: 'Requête invalide',
    status: 400,
    errors: [{ path: 'cursor', message: 'Curseur de page invalide.' }],
  });

export function feedbackRoutes({ auth, store, votes, comments, voteLimit }: FeedbackRoutesDeps) {
  const signedIn = requireUser(auth);

  return new Hono()
    .get(
      '/recipes/:id/comments',
      loadViewer(auth),
      validate('param', IdParamSchema),
      validate('query', CommentPageQuerySchema),
      async (c) => {
        const { id } = c.req.valid('param');
        const { cursor, limit } = c.req.valid('query');
        const after = cursor === undefined ? null : decodeCursor(cursor);
        if (cursor !== undefined && after === null) return invalidCursor(c);
        const recipe = await store.getById(id);
        if (!recipe) return recipeNotFound(c);
        const { viewer } = c.var;
        const page = await comments.page(id, { after, limit });
        // `canEdit` / `canDelete` dépendent du lecteur : aucune réponse ne doit être servie par un cache partagé.
        c.header('cache-control', 'no-store');
        return c.json({
          items: page.items.map((comment) => toCommentView(comment, viewer, recipe.ownerId)),
          nextCursor: page.next === null ? null : encodeCursor(page.next),
        });
      },
    )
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
