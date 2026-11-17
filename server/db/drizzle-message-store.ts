import { and, desc, eq, exists, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { randomUUID } from 'node:crypto';
import type { UserId } from '../auth/auth-service.js';
import { pairOf } from '../messages/message-rules.js';
import {
  ConversationIdSchema,
  type MessageStore,
  StoredConversationHeaderSchema,
  StoredMessageSchema,
} from '../messages/message-store.js';
import { toKeysetPage } from '../pagination/keyset-cursor.js';
import type { AppDatabase } from './drizzle-store.js';
import { conversations, groupMembers, messages, users } from './schema.js';

const mine = alias(groupMembers, 'mine');
const theirs = alias(groupMembers, 'theirs');

const isParticipant = (userId: UserId) =>
  or(eq(conversations.userLow, userId), eq(conversations.userHigh, userId));

const correspondentOf = (viewer: UserId) =>
  sql`CASE WHEN ${conversations.userLow} = ${viewer} THEN ${conversations.userHigh} ELSE ${conversations.userLow} END`;

const messageColumns = {
  id: messages.id,
  conversationId: messages.conversationId,
  senderId: messages.senderId,
  body: messages.body,
  recipeId: messages.recipeId,
  createdAt: messages.createdAt,
};

type MessageRow = Readonly<{
  id: string;
  conversationId: string;
  senderId: string;
  body: string;
  recipeId: string | null;
  createdAt: Date;
}>;

/** La base est une frontière : chaque ligne est revalidée avant de sortir du store. */
const toStoredMessage = (row: MessageRow) =>
  StoredMessageSchema.parse({ ...row, createdAt: row.createdAt.toISOString() });

export function createDrizzleMessageStore(db: AppDatabase): MessageStore {
  // Les deux participants partagent au moins un groupe : ≤ 10 adhésions de chaque côté, par index.
  const pairShareGroup: SQL = exists(
    db
      .select({ groupId: mine.groupId })
      .from(mine)
      .innerJoin(theirs, eq(theirs.groupId, mine.groupId))
      .where(
        and(eq(mine.userId, conversations.userLow), eq(theirs.userId, conversations.userHigh)),
      ),
  );

  return {
    // Deux ouvertures simultanées convergent : l'une insère, l'autre ne fait rien, toutes deux relisent.
    async open(viewer, recipient, at) {
      const pair = pairOf(viewer, recipient);
      if (!pair) return { kind: 'unavailable' };
      await db
        .insert(conversations)
        .select(
          db
            .select({
              id: sql<string>`${randomUUID()}`.as('id'),
              userLow: sql<string>`${pair.low}`.as('user_low'),
              userHigh: sql<string>`${pair.high}`.as('user_high'),
              lowReadAt: sql<Date | null>`NULL::timestamptz`.as('low_read_at'),
              highReadAt: sql<Date | null>`NULL::timestamptz`.as('high_read_at'),
              createdAt: sql<Date>`${at.toISOString()}::timestamptz`.as('created_at'),
            })
            .from(mine)
            .innerJoin(theirs, eq(theirs.groupId, mine.groupId))
            .where(and(eq(mine.userId, viewer), eq(theirs.userId, recipient)))
            .limit(1),
        )
        .onConflictDoNothing({ target: [conversations.userLow, conversations.userHigh] });
      const [row] = await db
        .select({ id: conversations.id })
        .from(conversations)
        .where(and(eq(conversations.userLow, pair.low), eq(conversations.userHigh, pair.high)));
      return row
        ? { kind: 'opened', id: ConversationIdSchema.parse(row.id) }
        : { kind: 'unavailable' };
    },

    async header(id, viewer) {
      const [row] = await db
        .select({
          id: conversations.id,
          correspondentId: users.id,
          correspondentName: users.name,
          canWrite: sql<boolean>`${pairShareGroup}`,
        })
        .from(conversations)
        .innerJoin(users, eq(users.id, correspondentOf(viewer)))
        .where(and(eq(conversations.id, id), isParticipant(viewer)));
      return row
        ? StoredConversationHeaderSchema.parse({
            id: row.id,
            correspondent: { id: row.correspondentId, name: row.correspondentName },
            canWrite: row.canWrite,
          })
        : null;
    },

    async page(id, viewer, { after, limit }) {
      const rows = await db
        .select(messageColumns)
        .from(messages)
        .innerJoin(conversations, eq(conversations.id, messages.conversationId))
        .where(
          and(
            eq(messages.conversationId, id),
            isParticipant(viewer),
            after === null
              ? undefined
              : sql`(${messages.createdAt}, ${messages.id}) < (${after.createdAt}::timestamptz, ${after.id})`,
          ),
        )
        .orderBy(desc(messages.createdAt), desc(messages.id))
        .limit(limit + 1);
      return toKeysetPage(rows.map(toStoredMessage), limit);
    },

    // Participation et groupe commun relus par l'insertion elle-même : aucune course lecture/écriture.
    async send(id, sender, { body, recipeId }, at) {
      const [row] = await db
        .insert(messages)
        .select(
          db
            .select({
              id: sql<string>`${randomUUID()}`.as('id'),
              conversationId: conversations.id,
              senderId: sql<string>`${sender}`.as('sender_id'),
              body: sql<string>`${body}`.as('body'),
              recipeId: sql<string | null>`${recipeId}::text`.as('recipe_id'),
              createdAt: sql<Date>`${at.toISOString()}::timestamptz`.as('created_at'),
            })
            .from(conversations)
            .where(and(eq(conversations.id, id), isParticipant(sender), pairShareGroup)),
        )
        .returning(messageColumns);
      return row ? toStoredMessage(row) : null;
    },
  };
}
