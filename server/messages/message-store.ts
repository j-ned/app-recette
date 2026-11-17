import { randomUUID } from 'node:crypto';
import * as z from 'zod';
import type { SendMessageInput } from '../../src/app/core/models/message.model.js';
import { type UserId, UserIdSchema } from '../auth/auth-service.js';
import {
  isPast,
  type KeysetPage,
  type KeysetPageRequest,
  newestFirst,
  toKeysetPage,
} from '../pagination/keyset-cursor.js';
import { pairOf } from './message-rules.js';

export const ConversationIdSchema = z.uuid().brand<'ConversationId'>();

export type ConversationId = z.infer<typeof ConversationIdSchema>;

const MessageIdSchema = z.uuid().brand<'MessageId'>();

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

export type OpenOutcome =
  Readonly<{ kind: 'opened'; id: ConversationId }> | Readonly<{ kind: 'unavailable' }>;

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
}

/** Adhésions et noms vus par le store mémoire des groupes ; Postgres les lit dans l'instruction. */
export interface CoMembership {
  shareGroup(a: UserId, b: UserId): boolean;
  knownName(id: UserId): string | null;
}

type ConversationRecord = Readonly<{ id: ConversationId; low: UserId; high: UserId }>;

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

  // Aucun `await` entre lecture et écriture : chaque opération est atomique dans la boucle d'événements.
  return {
    open(viewer, recipient) {
      const pair = pairOf(viewer, recipient);
      if (!pair) return Promise.resolve({ kind: 'unavailable' });
      const existing = conversations.find((c) => c.low === pair.low && c.high === pair.high);
      if (existing) return Promise.resolve({ kind: 'opened', id: existing.id });
      if (!co.shareGroup(viewer, recipient)) return Promise.resolve({ kind: 'unavailable' });
      const created: ConversationRecord = { id: ConversationIdSchema.parse(randomUUID()), ...pair };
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
  };
}
