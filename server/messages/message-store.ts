import { randomUUID } from 'node:crypto';
import * as z from 'zod';
import type { SendMessageInput } from '../../src/app/core/models/message.model.js';
import { UNREAD_CAP, type UnreadCount } from '../../src/app/core/models/unread-messages.model.js';
import { type UserId, UserIdSchema } from '../auth/auth-service.js';
import {
  isPast,
  type KeysetPage,
  type KeysetPageRequest,
  newestFirst,
  toKeysetPage,
} from '../pagination/keyset-cursor.js';
import { pairOf, type RetentionCutoffs } from './message-rules.js';

export const ConversationIdSchema = z.uuid().brand<'ConversationId'>();

export type ConversationId = z.infer<typeof ConversationIdSchema>;

export const MessageIdSchema = z.uuid().brand<'MessageId'>();

type MessageId = z.infer<typeof MessageIdSchema>;

export const StoredMessageSchema = z
  .object({
    id: MessageIdSchema,
    conversationId: ConversationIdSchema,
    senderId: UserIdSchema,
    body: z.string(),
    recipeId: z.string().nullable(),
    createdAt: z.iso.datetime(),
  })
  .readonly();

export type StoredMessage = z.infer<typeof StoredMessageSchema>;

export const StoredConversationHeaderSchema = z
  .object({
    id: ConversationIdSchema,
    correspondent: z.object({ id: UserIdSchema, name: z.string() }).readonly(),
    canWrite: z.boolean(),
  })
  .readonly();

export type StoredConversationHeader = z.infer<typeof StoredConversationHeaderSchema>;

export const MESSAGE_EXCERPT_LENGTH = 120;

export const StoredConversationSummarySchema = z
  .object({
    id: ConversationIdSchema,
    correspondent: z.object({ id: UserIdSchema, name: z.string() }).readonly(),
    lastMessage: z
      .object({ excerpt: z.string(), sentAt: z.iso.datetime(), senderId: UserIdSchema })
      .readonly(),
    unread: z.boolean(),
  })
  .readonly();

export type StoredConversationSummary = z.infer<typeof StoredConversationSummarySchema>;

/** Le curseur de la liste est l'instant du dernier message et l'identifiant de la conversation. */
const positionOf = (summary: StoredConversationSummary) => ({
  id: summary.id,
  createdAt: summary.lastMessage.sentAt,
});

export function toSummaryPage(
  rows: readonly StoredConversationSummary[],
  limit: number,
): KeysetPage<StoredConversationSummary> {
  const page = toKeysetPage(
    rows.map((summary) => ({ ...positionOf(summary), summary })),
    limit,
  );
  return { items: page.items.map(({ summary }) => summary), next: page.next };
}

/** `unread` peut avoir été compté jusqu'à `UNREAD_CAP + 1` seulement : au-delà, rien ne change. */
export function toUnreadCount(unread: number): UnreadCount {
  return { count: Math.min(unread, UNREAD_CAP), more: unread > UNREAD_CAP };
}

export type OpenOutcome =
  Readonly<{ kind: 'opened'; id: ConversationId }> | Readonly<{ kind: 'unavailable' }>;

type MessageRemovalOutcome = Readonly<{ kind: 'removed' | 'not-found' | 'not-author' }>;

export type PurgeReport = Readonly<{ messages: number; conversations: number }>;

export interface MessageStore {
  /** Retrouve ou crée la conversation de la paire ; créer exige un groupe commun. */
  open(viewer: UserId, recipient: UserId, at: Date): Promise<OpenOutcome>;
  /** `null` : conversation inconnue ou dont `viewer` n'est pas participant. */
  header(id: ConversationId, viewer: UserId): Promise<StoredConversationHeader | null>;
  /** Du plus récent au plus ancien ; page vide pour un non-participant. */
  page(
    id: ConversationId,
    viewer: UserId,
    request: KeysetPageRequest,
  ): Promise<KeysetPage<StoredMessage>>;
  /** `null` : non-participant, ou plus aucun groupe commun — rien n'est écrit. */
  send(
    id: ConversationId,
    sender: UserId,
    input: SendMessageInput,
    at: Date,
  ): Promise<StoredMessage | null>;
  /** Par dernier message décroissant puis id décroissant ; une conversation sans message n'apparaît pas. */
  list(viewer: UserId, request: KeysetPageRequest): Promise<KeysetPage<StoredConversationSummary>>;
  /** Avance seulement (jamais en arrière) ; `false` pour un non-participant. */
  markRead(id: ConversationId, viewer: UserId, through: Date): Promise<boolean>;
  unreadCount(viewer: UserId): Promise<UnreadCount>;
  /** `not-found` pour un non-participant ou un message hors de cette conversation ; permis en lecture seule. */
  remove(id: ConversationId, messageId: MessageId, actor: UserId): Promise<MessageRemovalOutcome>;
  /** Idempotent : conversations du compte et tous leurs messages, pour les deux participants. */
  eraseParticipant(userId: UserId): Promise<void>;
  /** Seuils stricts ; les messages d'abord, pour qu'une conversation vidée parte au même passage. */
  purge(cutoffs: RetentionCutoffs): Promise<PurgeReport>;
}

/** Adhésions et noms vus par le store mémoire des groupes ; Postgres les lit dans l'instruction. */
export interface CoMembership {
  shareGroup(a: UserId, b: UserId): boolean;
  knownName(id: UserId): string | null;
}

type ConversationRecord = Readonly<{
  id: ConversationId;
  low: UserId;
  high: UserId;
  lowReadAt: string | null;
  highReadAt: string | null;
  createdAt: string;
}>;

/** Store de développement et de test ; la prod utilise le store Drizzle. */
export function createInMemoryMessageStore(co: CoMembership): MessageStore {
  let conversations: readonly ConversationRecord[] = [];
  let messages: readonly StoredMessage[] = [];

  const correspondentOf = (conversation: ConversationRecord, viewer: UserId): UserId | null => {
    if (conversation.low === viewer) return conversation.high;
    if (conversation.high === viewer) return conversation.low;
    return null;
  };

  /** La conversation et le correspondant de `viewer`, s'il en est participant. */
  const joined = (id: ConversationId, viewer: UserId) => {
    const conversation = conversations.find((candidate) => candidate.id === id);
    const correspondent = conversation ? correspondentOf(conversation, viewer) : null;
    return conversation && correspondent ? { conversation, correspondent } : null;
  };

  const readMarkOf = (conversation: ConversationRecord, viewer: UserId) =>
    conversation.low === viewer ? conversation.lowReadAt : conversation.highReadAt;

  const isUnreadBy = (conversation: ConversationRecord, viewer: UserId) => {
    const mark = readMarkOf(conversation, viewer);
    return (message: StoredMessage) =>
      message.conversationId === conversation.id &&
      message.senderId !== viewer &&
      (mark === null || message.createdAt > mark);
  };

  const summaryOf = (
    conversation: ConversationRecord,
    viewer: UserId,
  ): StoredConversationSummary | null => {
    const correspondent = correspondentOf(conversation, viewer);
    const name = correspondent ? co.knownName(correspondent) : null;
    const [last] = messages
      .filter((message) => message.conversationId === conversation.id)
      .sort(newestFirst);
    if (!correspondent || name === null || !last) return null;
    return {
      id: conversation.id,
      correspondent: { id: correspondent, name },
      lastMessage: {
        excerpt: Array.from(last.body).slice(0, MESSAGE_EXCERPT_LENGTH).join(''),
        sentAt: last.createdAt,
        senderId: last.senderId,
      },
      unread: messages.some(isUnreadBy(conversation, viewer)),
    };
  };

  // Aucun `await` entre lecture et écriture : chaque opération est atomique dans la boucle d'événements.
  return {
    open(viewer, recipient, at) {
      const pair = pairOf(viewer, recipient);
      if (!pair) return Promise.resolve({ kind: 'unavailable' });
      const existing = conversations.find((c) => c.low === pair.low && c.high === pair.high);
      if (existing) return Promise.resolve({ kind: 'opened', id: existing.id });
      if (!co.shareGroup(viewer, recipient)) return Promise.resolve({ kind: 'unavailable' });
      const created: ConversationRecord = {
        id: ConversationIdSchema.parse(randomUUID()),
        ...pair,
        lowReadAt: null,
        highReadAt: null,
        createdAt: at.toISOString(),
      };
      conversations = [...conversations, created];
      return Promise.resolve({ kind: 'opened', id: created.id });
    },

    header(id, viewer) {
      const found = joined(id, viewer);
      const name = found ? co.knownName(found.correspondent) : null;
      if (!found || name === null) return Promise.resolve(null);
      return Promise.resolve({
        id,
        correspondent: { id: found.correspondent, name },
        canWrite: co.shareGroup(viewer, found.correspondent),
      });
    },

    page(id, viewer, { after, limit }) {
      if (!joined(id, viewer)) return Promise.resolve({ items: [], next: null });
      const rows = messages
        .filter((message) => message.conversationId === id)
        .filter((message) => after === null || isPast(message, after))
        .sort(newestFirst)
        .slice(0, limit + 1);
      return Promise.resolve(toKeysetPage(rows, limit));
    },

    send(id, sender, { body, recipeId }, at) {
      const found = joined(id, sender);
      if (!found || !co.shareGroup(sender, found.correspondent)) return Promise.resolve(null);
      const message = StoredMessageSchema.parse({
        id: randomUUID(),
        conversationId: id,
        senderId: sender,
        body,
        recipeId,
        createdAt: at.toISOString(),
      });
      messages = [...messages, message];
      return Promise.resolve(message);
    },

    list(viewer, { after, limit }) {
      const rows = conversations
        .map((conversation) => summaryOf(conversation, viewer))
        .filter((summary) => summary !== null)
        .filter((summary) => after === null || isPast(positionOf(summary), after))
        .sort((a, b) => newestFirst(positionOf(a), positionOf(b)))
        .slice(0, limit + 1);
      return Promise.resolve(toSummaryPage(rows, limit));
    },

    markRead(id, viewer, through) {
      if (!joined(id, viewer)) return Promise.resolve(false);
      const mark = through.toISOString();
      const advanced = (current: string | null) =>
        current !== null && current > mark ? current : mark;
      conversations = conversations.map((conversation) => {
        if (conversation.id !== id) return conversation;
        return conversation.low === viewer
          ? { ...conversation, lowReadAt: advanced(conversation.lowReadAt) }
          : { ...conversation, highReadAt: advanced(conversation.highReadAt) };
      });
      return Promise.resolve(true);
    },

    unreadCount(viewer) {
      const unread = conversations
        .filter((conversation) => correspondentOf(conversation, viewer) !== null)
        .reduce(
          (total, conversation) => total + messages.filter(isUnreadBy(conversation, viewer)).length,
          0,
        );
      return Promise.resolve(toUnreadCount(unread));
    },

    remove(id, messageId, actor) {
      const target = joined(id, actor)
        ? messages.find((message) => message.id === messageId && message.conversationId === id)
        : undefined;
      if (!target) return Promise.resolve({ kind: 'not-found' });
      if (target.senderId !== actor) return Promise.resolve({ kind: 'not-author' });
      messages = messages.filter((message) => message.id !== messageId);
      return Promise.resolve({ kind: 'removed' });
    },

    eraseParticipant(userId) {
      const erased = new Set(
        conversations
          .filter((conversation) => correspondentOf(conversation, userId) !== null)
          .map((conversation) => conversation.id),
      );
      conversations = conversations.filter((conversation) => !erased.has(conversation.id));
      messages = messages.filter((message) => !erased.has(message.conversationId));
      return Promise.resolve();
    },

    purge({ messagesBefore, emptyConversationsBefore }) {
      const messageCutoff = messagesBefore.toISOString();
      const conversationCutoff = emptyConversationsBefore.toISOString();
      const keptMessages = messages.filter((message) => message.createdAt >= messageCutoff);
      const keptConversations = conversations.filter(
        (conversation) =>
          conversation.createdAt >= conversationCutoff ||
          keptMessages.some((message) => message.conversationId === conversation.id),
      );
      const report = {
        messages: messages.length - keptMessages.length,
        conversations: conversations.length - keptConversations.length,
      };
      messages = keptMessages;
      conversations = keptConversations;
      return Promise.resolve(report);
    },
  };
}
