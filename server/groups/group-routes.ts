import { Hono, type Context, type MiddlewareHandler } from 'hono';
import {
  CreateGroupSchema,
  InvitationPreviewSchema,
  InvitationRequestSchema,
  IssuedInvitationSchema,
  IssueInvitationSchema,
  JoinedGroupSchema,
  LeftGroupSchema,
  UpdateGroupSchema,
} from '../../src/app/core/models/group.model.js';
import { GroupRecipePageSchema } from '../../src/app/core/models/recipe.model.js';
import { GroupRecipePageQuerySchema } from '../../src/app/core/models/recipe-visibility.model.js';
import { type AuthService, UserIdSchema } from '../auth/auth-service.js';
import { requireUser } from '../auth/session.js';
import { listScopeOf } from '../moderation/read-scope.js';
import { invalidCursor } from '../pagination/invalid-cursor.js';
import { decodeCursor, encodeCursor } from '../pagination/keyset-cursor.js';
import { problem } from '../problem.js';
import type { Clock } from '../rate-limit.js';
import { recipeViews, type VoteCounter } from '../recipes/recipe-view.js';
import type { RecipeStore } from '../store.js';
import { validate } from '../validate.js';
import { GroupIdSchema, type GroupStore } from './group-store.js';
import { toGroupDetailView } from './group-view.js';
import { invitationTokenHash, newInvitationToken } from './invitation-token.js';

interface GroupRoutesDeps {
  readonly auth: AuthService;
  readonly groups: GroupStore;
  readonly store: RecipeStore;
  readonly votes: VoteCounter;
  readonly clock: Clock;
  readonly groupCreateLimit: MiddlewareHandler;
  readonly groupInviteLimit: MiddlewareHandler;
  readonly groupJoinLimit: MiddlewareHandler;
  readonly writeLimit: MiddlewareHandler;
}

const DAY_MS = 86_400_000;

/** Même réponse pour un groupe inconnu, un non-membre et un identifiant mal formé : rien ne fuit. */
const notFound = (c: Context) => problem(c, { title: 'Ressource introuvable', status: 404 });

const ownerOnly = (c: Context) =>
  problem(c, {
    title: 'Action réservée au propriétaire du groupe',
    status: 403,
    code: 'GROUP_OWNER_ONLY',
  });

const quotaReached = (c: Context) =>
  problem(c, {
    title: 'Nombre maximal de groupes atteint',
    status: 409,
    code: 'GROUP_QUOTA_REACHED',
  });

/** Seule la session d'un compte dont l'effacement a commencé peut l'obtenir. */
const accountClosing = (c: Context) =>
  problem(c, { title: 'Compte en cours de suppression', status: 409, code: 'ACCOUNT_CLOSING' });

/** Inconnu, expiré ou révoqué : même réponse, sans rien du groupe. */
const invitationInvalid = (c: Context) =>
  problem(c, {
    title: 'Ce lien d’invitation n’est plus valide',
    status: 404,
    code: 'INVITATION_INVALID',
  });

/** Le jeton ne voyage que dans un corps JSON : un chemin ou une chaîne de requête finirait dans les journaux. */
export function groupRoutes({
  auth,
  groups,
  store,
  votes,
  clock,
  groupCreateLimit,
  groupInviteLimit,
  groupJoinLimit,
  writeLimit,
}: GroupRoutesDeps) {
  const signedIn = requireUser(auth);
  const now = () => new Date(clock.now());

  return new Hono()
    .get('/groups', signedIn, async (c) => {
      c.header('cache-control', 'no-store');
      return c.json(await groups.listFor(c.var.viewer.id));
    })
    .post('/groups', groupCreateLimit, signedIn, validate('json', CreateGroupSchema), async (c) => {
      const { viewer } = c.var;
      const at = now();
      const outcome = await groups.create(
        { id: viewer.id, name: viewer.name },
        c.req.valid('json'),
        at,
      );
      switch (outcome.kind) {
        case 'quota-reached':
          return quotaReached(c);
        case 'account-closing':
          return accountClosing(c);
        case 'created':
          return c.json(toGroupDetailView(outcome.group, viewer.id, at), 201);
      }
    })
    .get('/groups/:id', signedIn, async (c) => {
      c.header('cache-control', 'no-store');
      const id = GroupIdSchema.safeParse(c.req.param('id'));
      const group = id.success ? await groups.getForMember(id.data, c.var.viewer.id) : null;
      return group ? c.json(toGroupDetailView(group, c.var.viewer.id, now())) : notFound(c);
    })
    .get(
      '/groups/:id/recipes',
      signedIn,
      validate('query', GroupRecipePageQuerySchema),
      async (c) => {
        c.header('cache-control', 'no-store');
        const { cursor, limit } = c.req.valid('query');
        const after = cursor === undefined ? null : decodeCursor(cursor);
        if (cursor !== undefined && after === null) return invalidCursor(c);
        const { viewer } = c.var;
        const id = GroupIdSchema.safeParse(c.req.param('id'));
        const group = id.success ? await groups.getForMember(id.data, viewer.id) : null;
        if (!group) return notFound(c);
        const page = await store.pageInGroup(group.id, { after, limit }, listScopeOf(viewer));
        return c.json(
          GroupRecipePageSchema.parse({
            items: await recipeViews(page.items, viewer, votes),
            nextCursor: page.next === null ? null : encodeCursor(page.next),
          }),
        );
      },
    )
    .patch('/groups/:id', writeLimit, signedIn, validate('json', UpdateGroupSchema), async (c) => {
      const { viewer } = c.var;
      const id = GroupIdSchema.safeParse(c.req.param('id'));
      if (!id.success) return notFound(c);
      const outcome = await groups.update(id.data, viewer.id, c.req.valid('json'));
      switch (outcome.kind) {
        case 'not-found':
          return notFound(c);
        case 'not-owner':
          return ownerOnly(c);
        case 'done':
          return c.json(toGroupDetailView(outcome.value, viewer.id, now()));
      }
    })
    .delete('/groups/:id', writeLimit, signedIn, async (c) => {
      const id = GroupIdSchema.safeParse(c.req.param('id'));
      if (!id.success) return notFound(c);
      const outcome = await groups.remove(id.data, c.var.viewer.id);
      switch (outcome.kind) {
        case 'not-found':
          return notFound(c);
        case 'not-owner':
          return ownerOnly(c);
        case 'done':
          return c.body(null, 204);
      }
    })
    .delete('/groups/:id/membership', writeLimit, signedIn, async (c) => {
      const id = GroupIdSchema.safeParse(c.req.param('id'));
      if (!id.success) return notFound(c);
      const outcome = await groups.leave(id.data, c.var.viewer.id);
      switch (outcome.kind) {
        case 'not-found':
          return notFound(c);
        case 'left':
        case 'transferred':
          return c.json(LeftGroupSchema.parse({ outcome: 'left' }));
        case 'group-deleted':
          return c.json(LeftGroupSchema.parse({ outcome: 'group-deleted' }));
      }
    })
    .delete('/groups/:id/members/:memberId', writeLimit, signedIn, async (c) => {
      const id = GroupIdSchema.safeParse(c.req.param('id'));
      const member = UserIdSchema.safeParse(c.req.param('memberId'));
      if (!id.success || !member.success) return notFound(c);
      const outcome = await groups.removeMember(id.data, c.var.viewer.id, member.data);
      switch (outcome.kind) {
        case 'not-found':
          return notFound(c);
        case 'not-owner':
          return ownerOnly(c);
        case 'owner-target':
          return problem(c, {
            title: 'Le propriétaire ne peut pas se retirer du groupe',
            status: 409,
            code: 'OWNER_NOT_REMOVABLE',
          });
        case 'removed':
          return c.body(null, 204);
      }
    })
    .put(
      '/groups/:id/invitation',
      groupInviteLimit,
      signedIn,
      validate('json', IssueInvitationSchema),
      async (c) => {
        c.header('cache-control', 'no-store');
        const id = GroupIdSchema.safeParse(c.req.param('id'));
        if (!id.success) return notFound(c);
        const at = now();
        const expiresAt = new Date(at.getTime() + c.req.valid('json').durationDays * DAY_MS);
        const { token, hash } = newInvitationToken();
        const outcome = await groups.issueInvitation(id.data, c.var.viewer.id, {
          tokenHash: hash,
          expiresAt,
          at,
        });
        switch (outcome.kind) {
          case 'not-found':
            return notFound(c);
          case 'not-owner':
            return ownerOnly(c);
          case 'done':
            return c.json(
              IssuedInvitationSchema.parse({ token, expiresAt: expiresAt.toISOString() }),
            );
        }
      },
    )
    .delete('/groups/:id/invitation', groupInviteLimit, signedIn, async (c) => {
      const id = GroupIdSchema.safeParse(c.req.param('id'));
      if (!id.success) return notFound(c);
      const outcome = await groups.revokeInvitation(id.data, c.var.viewer.id);
      switch (outcome.kind) {
        case 'not-found':
          return notFound(c);
        case 'not-owner':
          return ownerOnly(c);
        case 'done':
          return c.body(null, 204);
      }
    })
    .post(
      '/invitations/preview',
      groupJoinLimit,
      signedIn,
      validate('json', InvitationRequestSchema),
      async (c) => {
        c.header('cache-control', 'no-store');
        const outcome = await groups.previewInvitation(
          invitationTokenHash(c.req.valid('json').token),
          c.var.viewer.id,
          now(),
        );
        switch (outcome.kind) {
          case 'invalid':
            return invitationInvalid(c);
          case 'invited':
            return c.json(
              InvitationPreviewSchema.parse({
                status: 'invited',
                groupName: outcome.groupName,
                memberCount: outcome.memberCount,
              }),
            );
          case 'member':
            return c.json(
              InvitationPreviewSchema.parse({
                status: 'member',
                groupId: outcome.groupId,
                groupName: outcome.groupName,
              }),
            );
        }
      },
    )
    .post(
      '/invitations/accept',
      groupJoinLimit,
      signedIn,
      validate('json', InvitationRequestSchema),
      async (c) => {
        const { viewer } = c.var;
        const outcome = await groups.join(
          invitationTokenHash(c.req.valid('json').token),
          { id: viewer.id, name: viewer.name },
          now(),
        );
        switch (outcome.kind) {
          case 'invalid':
            return invitationInvalid(c);
          case 'group-full':
            return problem(c, { title: 'Groupe complet', status: 409, code: 'GROUP_FULL' });
          case 'quota-reached':
            return quotaReached(c);
          case 'account-closing':
            return accountClosing(c);
          case 'joined':
          case 'already-member':
            return c.json(JoinedGroupSchema.parse({ groupId: outcome.groupId }));
        }
      },
    );
}
