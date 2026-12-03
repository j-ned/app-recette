import { Hono, type Context, type MiddlewareHandler } from 'hono';
import {
  ConversationListQuerySchema,
  ConversationRefSchema,
  MarkReadSchema,
  OpenConversationSchema,
  SendMessageSchema,
  SentMessageSchema,
  ThreadQuerySchema,
} from '../../src/app/core/models/message.model.js';
import { UnreadCountSchema } from '../../src/app/core/models/unread-messages.model.js';
import { type AuthService, UserIdSchema, type Viewer } from '../auth/auth-service.js';
import { requireUser } from '../auth/session.js';
import { listScopeOf } from '../moderation/read-scope.js';
import { invalidCursor } from '../pagination/invalid-cursor.js';
import { decodeCursor } from '../pagination/keyset-cursor.js';
import { problem } from '../problem.js';
import type { Clock } from '../rate-limit.js';
import { recipeViews, type VoteCounter } from '../recipes/recipe-view.js';
import type { RecipeStore } from '../store.js';
import { validate } from '../validate.js';
import { clampReadMark } from './message-rules.js';
import { ConversationIdSchema, MessageIdSchema, type MessageStore } from './message-store.js';
import { toConversationListPageView, toMessageView, toThreadPageView } from './message-view.js';

interface MessageRoutesDeps {
  readonly auth: AuthService;
  readonly messages: MessageStore;
  readonly store: RecipeStore;
  readonly votes: VoteCounter;
  readonly clock: Clock;
  /** Partagé par l'ouverture et l'envoi : deux seaux doubleraient le sondage d'identifiants. */
  readonly messageLimit: MiddlewareHandler;
  readonly writeLimit: MiddlewareHandler;
}

/** Même réponse pour une conversation inconnue, d'autrui ou un identifiant mal formé : rien ne fuit. */
const notFound = (c: Context) => problem(c, { title: 'Ressource introuvable', status: 404 });

/** Inconnu, soi-même ou sans groupe commun : même réponse, sans rien du compte visé. */
const recipientUnavailable = (c: Context) =>
  problem(c, {
    title: 'Destinataire indisponible',
    status: 422,
    code: 'RECIPIENT_UNAVAILABLE',
  });

/** Inconnue ou illisible par l'expéditeur, quelle qu'en soit la raison : même réponse, rien de la recette. */
const recipeUnavailable = (c: Context) =>
  problem(c, { title: 'Recette indisponible', status: 422, code: 'RECIPE_UNAVAILABLE' });

const authorOnly = (c: Context) =>
  problem(c, {
    title: 'Action réservée à l’auteur du message',
    status: 403,
    code: 'MESSAGE_AUTHOR_ONLY',
  });

const readOnly = (c: Context) =>
  problem(c, {
    title: 'Conversation en lecture seule',
    status: 409,
    code: 'CONVERSATION_READ_ONLY',
  });

export function messageRoutes({
  auth,
  messages,
  store,
  votes,
  clock,
  messageLimit,
  writeLimit,
}: MessageRoutesDeps) {
  const signedIn = requireUser(auth);
  const now = () => new Date(clock.now());
  // Même portée que le catalogue du lecteur : l'administration n'y gagne aucun accès.
  const readableRecipes = async (ids: readonly string[], viewer: Viewer) =>
    recipeViews(await store.listVisibleAmong(ids, listScopeOf(viewer)), viewer, votes);

  return new Hono()
    .post(
      '/conversations',
      messageLimit,
      signedIn,
      validate('json', OpenConversationSchema),
      async (c) => {
        const recipient = UserIdSchema.parse(c.req.valid('json').recipientId);
        const outcome = await messages.open(c.var.viewer.id, recipient, now());
        switch (outcome.kind) {
          case 'opened':
            return c.json(ConversationRefSchema.parse({ id: outcome.id }));
          case 'unavailable':
            return recipientUnavailable(c);
        }
      },
    )
    .get(
      '/conversations/:id/messages',
      signedIn,
      validate('query', ThreadQuerySchema),
      async (c) => {
        const id = ConversationIdSchema.safeParse(c.req.param('id'));
        if (!id.success) return notFound(c);
        const { cursor, limit } = c.req.valid('query');
        const after = cursor === undefined ? null : decodeCursor(cursor);
        if (cursor !== undefined && after === null) return invalidCursor(c);
        const { viewer } = c.var;
        const header = await messages.header(id.data, viewer.id);
        if (!header) return notFound(c);
        const page = await messages.page(id.data, viewer.id, { after, limit });
        const cited = page.items.flatMap(({ recipeId }) => (recipeId === null ? [] : [recipeId]));
        const readable = await readableRecipes(cited, viewer);
        c.header('cache-control', 'no-store');
        return c.json(toThreadPageView(header, page, viewer.id, readable));
      },
    )
    .get('/conversations', signedIn, validate('query', ConversationListQuerySchema), async (c) => {
      const { cursor, limit } = c.req.valid('query');
      const after = cursor === undefined ? null : decodeCursor(cursor);
      if (cursor !== undefined && after === null) return invalidCursor(c);
      const viewer = c.var.viewer.id;
      const page = await messages.list(viewer, { after, limit });
      c.header('cache-control', 'no-store');
      return c.json(toConversationListPageView(page, viewer));
    })
    .put(
      '/conversations/:id/read',
      writeLimit,
      signedIn,
      validate('json', MarkReadSchema),
      async (c) => {
        const id = ConversationIdSchema.safeParse(c.req.param('id'));
        if (!id.success) return notFound(c);
        const viewer = c.var.viewer.id;
        const through = clampReadMark(new Date(c.req.valid('json').through), now());
        if (!(await messages.markRead(id.data, viewer, through))) return notFound(c);
        return c.json(UnreadCountSchema.parse(await messages.unreadCount(viewer)));
      },
    )
    .delete('/conversations/:id/messages/:messageId', writeLimit, signedIn, async (c) => {
      const id = ConversationIdSchema.safeParse(c.req.param('id'));
      const messageId = MessageIdSchema.safeParse(c.req.param('messageId'));
      if (!id.success || !messageId.success) return notFound(c);
      const outcome = await messages.remove(id.data, messageId.data, c.var.viewer.id);
      switch (outcome.kind) {
        case 'removed':
          return c.body(null, 204);
        case 'not-author':
          return authorOnly(c);
        case 'not-found':
          return notFound(c);
      }
    })
    .get('/messages/unread', signedIn, async (c) => {
      const unread = await messages.unreadCount(c.var.viewer.id);
      c.header('cache-control', 'no-store');
      return c.json(UnreadCountSchema.parse(unread));
    })
    .post(
      '/conversations/:id/messages',
      messageLimit,
      signedIn,
      validate('json', SendMessageSchema),
      async (c) => {
        const id = ConversationIdSchema.safeParse(c.req.param('id'));
        if (!id.success) return notFound(c);
        const sender = c.var.viewer;
        const header = await messages.header(id.data, sender.id);
        if (!header) return notFound(c);
        if (!header.canWrite) return readOnly(c);
        const input = c.req.valid('json');
        const cited = await readableRecipes(
          input.recipeId === null ? [] : [input.recipeId],
          sender,
        );
        if (input.recipeId !== null && cited.length === 0) return recipeUnavailable(c);
        // Le dernier groupe commun peut disparaître entre la lecture et l'envoi : l'insertion tranche.
        const sent = await messages.send(id.data, sender.id, input, now());
        if (!sent) return readOnly(c);
        return c.json(
          SentMessageSchema.parse({ item: toMessageView(sent, sender.id, cited), recipes: cited }),
          201,
        );
      },
    );
}
