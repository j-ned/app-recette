import { Hono, type Context, type MiddlewareHandler } from 'hono';
import {
  CommentPageQuerySchema,
  CreateCommentSchema,
  UpdateCommentSchema,
} from '../../src/app/core/models/recipe-comment.model.js';
import { CastVoteSchema, type VoteTally } from '../../src/app/core/models/recipe-vote.model.js';
import type { AuthService, UserId, Viewer } from '../auth/auth-service.js';
import { loadViewer, requireUser } from '../auth/session.js';
import { type ReadScope, readScopeOf } from '../moderation/read-scope.js';
import { invalidCursor } from '../pagination/invalid-cursor.js';
import { decodeCursor, encodeCursor } from '../pagination/keyset-cursor.js';
import { problem } from '../problem.js';
import type { Clock } from '../rate-limit.js';
import type { RecipeStore } from '../store.js';
import { IdParamSchema, validate } from '../validate.js';
import { decideCommentAction } from './comment-authorization.js';
import type { CommentStore } from './comment-store.js';
import { toCommentView } from './comment-view.js';
import { ratingOf } from './recipe-rating.js';
import type { StoredVoteTally, VoteStore } from './vote-store.js';

interface FeedbackRoutesDeps {
  readonly auth: AuthService;
  readonly store: RecipeStore;
  readonly votes: VoteStore;
  readonly comments: CommentStore;
  readonly clock: Clock;
  readonly voteLimit: MiddlewareHandler;
  readonly commentLimit: MiddlewareHandler;
  readonly writeLimit: MiddlewareHandler;
}

const tallyView = (stored: StoredVoteTally): VoteTally => ({ ...stored, rating: ratingOf(stored) });

const notFound = (c: Context) => problem(c, { title: 'Ressource introuvable', status: 404 });

const FORBIDDEN_TITLES = {
  edit: 'Action réservée à l’auteur du commentaire',
  delete: 'Action réservée à l’auteur du commentaire ou de la recette',
} as const;

export function feedbackRoutes({
  auth,
  store,
  votes,
  comments,
  clock,
  voteLimit,
  commentLimit,
  writeLimit,
}: FeedbackRoutesDeps) {
  const signedIn = requireUser(auth);
  const now = () => new Date(clock.now());

  /** L'existence passe avant le droit : 404 pour un commentaire inconnu, 403 ensuite. */
  async function actOnComment(
    c: Context,
    {
      id,
      viewer,
      action,
    }: Readonly<{
      id: string;
      viewer: Extract<Viewer, { kind: 'user' }>;
      action: 'edit' | 'delete';
    }>,
    write: (recipeOwnerId: UserId | null) => Promise<Response>,
  ): Promise<Response> {
    const scope = readScopeOf(viewer);
    const comment = await comments.getById(id, scope);
    const recipeOwnerId = comment
      ? ((await store.getById(comment.recipeId, scope))?.ownerId ?? null)
      : null;
    const decision = decideCommentAction(comment, recipeOwnerId, viewer, action);
    if (decision.kind === 'forbidden') {
      return problem(c, { title: FORBIDDEN_TITLES[action], status: 403 });
    }
    if (decision.kind === 'not-found') return notFound(c);
    return write(recipeOwnerId);
  }

  // La recette peut disparaître entre l'écriture et la relecture : 404 plutôt qu'un corps nul.
  async function tallyOrNotFound(
    c: Context,
    recipeId: string,
    voter: UserId,
    scope: ReadScope,
  ): Promise<Response> {
    const tally = await votes.tally(recipeId, voter, scope);
    return tally ? c.json(tallyView(tally)) : notFound(c);
  }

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
        const { viewer } = c.var;
        const scope = readScopeOf(viewer);
        const recipe = await store.getById(id, scope);
        if (!recipe) return notFound(c);
        const page = await comments.page(id, { after, limit }, scope);
        // `canEdit` / `canDelete` dépendent du lecteur : aucune réponse ne doit être servie par un cache partagé.
        c.header('cache-control', 'no-store');
        return c.json({
          items: page.items.map((comment) => toCommentView(comment, viewer, recipe.ownerId)),
          nextCursor: page.next === null ? null : encodeCursor(page.next),
        });
      },
    )
    .post(
      '/recipes/:id/comments',
      commentLimit,
      signedIn,
      validate('param', IdParamSchema),
      validate('json', CreateCommentSchema),
      async (c) => {
        const { id } = c.req.valid('param');
        const { viewer } = c.var;
        const created = await comments.create(
          id,
          viewer,
          c.req.valid('json'),
          now(),
          readScopeOf(viewer),
        );
        if (!created) return notFound(c);
        // L'auteur a tous les droits sur son commentaire : le propriétaire de la recette n'y change rien.
        return c.json(toCommentView(created, viewer, null), 201);
      },
    )
    .patch(
      '/comments/:id',
      writeLimit,
      signedIn,
      validate('param', IdParamSchema),
      validate('json', UpdateCommentSchema),
      async (c) => {
        const { id } = c.req.valid('param');
        const { viewer } = c.var;
        return actOnComment(c, { id, viewer, action: 'edit' }, async (recipeOwnerId) => {
          const updated = await comments.update(id, c.req.valid('json'), now());
          return updated ? c.json(toCommentView(updated, viewer, recipeOwnerId)) : notFound(c);
        });
      },
    )
    .delete('/comments/:id', writeLimit, signedIn, validate('param', IdParamSchema), async (c) => {
      const { id } = c.req.valid('param');
      return actOnComment(c, { id, viewer: c.var.viewer, action: 'delete' }, async () =>
        (await comments.remove(id)) ? c.body(null, 204) : notFound(c),
      );
    })
    .get('/recipes/:id/votes', loadViewer(auth), validate('param', IdParamSchema), async (c) => {
      const { id } = c.req.valid('param');
      const { viewer } = c.var;
      const tally = await votes.tally(
        id,
        viewer.kind === 'user' ? viewer.id : null,
        readScopeOf(viewer),
      );
      if (!tally) return notFound(c);
      // `mine` dépend du lecteur : aucune réponse ne doit être servie par un cache partagé.
      c.header('cache-control', 'no-store');
      return c.json(tallyView(tally));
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
        const scope = readScopeOf(viewer);
        if (!(await votes.cast(viewer.id, id, c.req.valid('json').value, scope))) {
          return notFound(c);
        }
        return tallyOrNotFound(c, id, viewer.id, scope);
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
        const scope = readScopeOf(viewer);
        if (!(await votes.tally(id, viewer.id, scope))) return notFound(c);
        await votes.retract(viewer.id, id);
        return tallyOrNotFound(c, id, viewer.id, scope);
      },
    );
}
