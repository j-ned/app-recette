import {
  and,
  count,
  desc,
  eq,
  exists,
  inArray,
  lt,
  ne,
  not,
  or,
  sql,
  type SQL,
  type SQLWrapper,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { randomUUID } from 'node:crypto';
import type { UserId } from '../auth/auth-service.js';
import { pairOf } from '../messages/message-rules.js';
import { UNREAD_CAP } from '../../src/app/core/models/unread-messages.model.js';
import {
  ConversationIdSchema,
  MESSAGE_EXCERPT_LENGTH,
  type MessageStore,
  StoredConversationHeaderSchema,
  StoredConversationSummarySchema,
  StoredMessageSchema,
  toSummaryPage,
  toUnreadCount,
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

const readMarkOf = (viewer: UserId) =>
  sql`CASE WHEN ${conversations.userLow} = ${viewer} THEN ${conversations.lowReadAt} ELSE ${conversations.highReadAt} END`;

/** Message de la conversation courante reçu par `viewer` après sa marque de lecture (`NULL` : jamais lu). */
const unreadBy = (viewer: UserId) =>
  and(
    eq(messages.conversationId, conversations.id),
    ne(messages.senderId, viewer),
    sql`(${readMarkOf(viewer)} IS NULL OR ${messages.createdAt} > ${readMarkOf(viewer)})`,
  );

/** La marque n'avance que pour le côté du lecteur, et jamais en arrière (`GREATEST` ignore `NULL`). */
const advancedMark = (side: SQLWrapper, mark: SQLWrapper, viewer: UserId, through: Date) =>
  sql`CASE WHEN ${side} = ${viewer} THEN GREATEST(${mark}, ${through.toISOString()}::timestamptz) ELSE ${mark} END`;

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

    // Une instruction par page : dernier message par `LATERAL … LIMIT 1` et non-lu par `EXISTS`, sans N+1.
    async list(viewer, { after, limit }) {
      const last = db
        .select({
          excerpt: sql<string>`left(${messages.body}, ${MESSAGE_EXCERPT_LENGTH})`.as('excerpt'),
          senderId: messages.senderId,
          createdAt: messages.createdAt,
        })
        .from(messages)
        .where(eq(messages.conversationId, conversations.id))
        .orderBy(desc(messages.createdAt), desc(messages.id))
        .limit(1)
        .as('last');
      const rows = await db
        .select({
          id: conversations.id,
          correspondentId: users.id,
          correspondentName: users.name,
          excerpt: last.excerpt,
          senderId: last.senderId,
          sentAt: last.createdAt,
          unread: exists(db.select({ id: messages.id }).from(messages).where(unreadBy(viewer))),
        })
        .from(conversations)
        .innerJoinLateral(last, sql`true`)
        .innerJoin(users, eq(users.id, correspondentOf(viewer)))
        .where(
          and(
            isParticipant(viewer),
            after === null
              ? undefined
              : sql`(${last.createdAt}, ${conversations.id}) < (${after.createdAt}::timestamptz, ${after.id})`,
          ),
        )
        .orderBy(desc(last.createdAt), desc(conversations.id))
        .limit(limit + 1);
      return toSummaryPage(
        rows.map((row) =>
          StoredConversationSummarySchema.parse({
            id: row.id,
            correspondent: { id: row.correspondentId, name: row.correspondentName },
            lastMessage: {
              excerpt: row.excerpt,
              sentAt: row.sentAt.toISOString(),
              senderId: row.senderId,
            },
            unread: row.unread,
          }),
        ),
        limit,
      );
    },

    async markRead(id, viewer, through) {
      const marked = await db
        .update(conversations)
        .set({
          lowReadAt: advancedMark(conversations.userLow, conversations.lowReadAt, viewer, through),
          highReadAt: advancedMark(
            conversations.userHigh,
            conversations.highReadAt,
            viewer,
            through,
          ),
        })
        .where(and(eq(conversations.id, id), isParticipant(viewer)))
        .returning({ id: conversations.id });
      return marked.length > 0;
    },

    // Compter au-delà de `UNREAD_CAP + 1` ne changerait rien à l'affichage : la sous-requête s'arrête là.
    async unreadCount(viewer) {
      const capped = db
        .select({ id: messages.id })
        .from(messages)
        .innerJoin(conversations, unreadBy(viewer))
        .where(isParticipant(viewer))
        .limit(UNREAD_CAP + 1)
        .as('capped');
      const [row] = await db.select({ unread: count() }).from(capped);
      return toUnreadCount(row?.unread ?? 0);
    },

    // Une instruction : la cible est lue dans le même instantané que la suppression, qui seule fait foi.
    async remove(id, messageId, actor) {
      const target = db.$with('target').as(
        db
          .select({ id: messages.id, senderId: messages.senderId })
          .from(messages)
          .innerJoin(conversations, eq(conversations.id, messages.conversationId))
          .where(
            and(eq(messages.id, messageId), eq(messages.conversationId, id), isParticipant(actor)),
          ),
      );
      const removed = db.$with('removed').as(
        db
          .delete(messages)
          .where(
            and(
              inArray(messages.id, db.select({ id: target.id }).from(target)),
              eq(messages.senderId, actor),
            ),
          )
          .returning({ id: messages.id }),
      );
      const [row] = await db
        .with(target, removed)
        .select({ senderId: target.senderId, removedId: removed.id })
        .from(target)
        .leftJoin(removed, eq(removed.id, target.id));
      if (!row) return { kind: 'not-found' };
      if (row.removedId !== null) return { kind: 'removed' };
      // Son propre message introuvable à la suppression : une demande concurrente l'a déjà retiré.
      return { kind: row.senderId === actor ? 'not-found' : 'not-author' };
    },

    // Les messages suivent par la cascade de `conversation_id`.
    async eraseParticipant(userId) {
      await db.delete(conversations).where(isParticipant(userId));
    },

    // Deux instructions idempotentes : une panne entre elles est rattrapée au passage suivant.
    async purge({ messagesBefore, emptyConversationsBefore }) {
      const expired = db
        .$with('expired')
        .as(
          db
            .delete(messages)
            .where(lt(messages.createdAt, messagesBefore))
            .returning({ id: messages.id }),
        );
      const [purgedMessages] = await db.with(expired).select({ n: count() }).from(expired);
      const emptied = db.$with('emptied').as(
        db
          .delete(conversations)
          .where(
            and(
              lt(conversations.createdAt, emptyConversationsBefore),
              not(
                exists(
                  db
                    .select({ id: messages.id })
                    .from(messages)
                    .where(eq(messages.conversationId, conversations.id)),
                ),
              ),
            ),
          )
          .returning({ id: conversations.id }),
      );
      const [purgedConversations] = await db.with(emptied).select({ n: count() }).from(emptied);
      return { messages: purgedMessages?.n ?? 0, conversations: purgedConversations?.n ?? 0 };
    },
  };
}
