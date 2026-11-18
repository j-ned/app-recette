import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/pglite';
import { assert } from 'vitest';
import { z } from 'zod';
import { UserIdSchema } from '../auth/auth-service.js';
import { createDrizzleGroupStore } from '../db/drizzle-group-store.js';
import { createDrizzleMessageStore } from '../db/drizzle-message-store.js';
import { type AppDatabase, createDrizzleStore } from '../db/drizzle-store.js';
import * as schema from '../db/schema.js';
import type { Transact } from '../db/transactions.js';
import type { GroupId, GroupMemberIdentity, GroupStore } from '../groups/group-store.js';
import { createInMemoryRecipesAndGroups } from '../groups/in-memory-recipes-and-groups.js';
import { pairOf } from '../messages/message-rules.js';
import { createInMemoryMessageStore, type MessageStore } from '../messages/message-store.js';
import type { Clock } from '../rate-limit.js';
import type { RecipeStore } from '../store.js';
import { pgliteHarness } from './auth-spec-harness.js';
import { ana, bob, cleo, createdGroup, eve } from './group-audience.js';
import { jsonRequest } from './groups.js';
import { migratedPglite } from './pglite.js';
import type { TestSession } from './session.js';
import { buildTestApp, type TestApp } from './test-app.js';

export type SendMessageInput = Parameters<MessageStore['send']>[2];

export const aSendMessageInput = (overrides: Partial<SendMessageInput> = {}): SendMessageInput => ({
  body: 'Bonjour, tu as la recette du gratin ?',
  recipeId: null,
  ...overrides,
});

export interface MessageHarness {
  readonly messages: MessageStore;
  readonly groups: GroupStore;
  readonly dispose: () => Promise<void>;
}

function memoryHarness(): Promise<MessageHarness> {
  const { groups } = createInMemoryRecipesAndGroups();
  return Promise.resolve({
    messages: createInMemoryMessageStore(groups),
    groups,
    dispose: () => Promise.resolve(),
  });
}

export interface PostgresMessageHarness extends MessageHarness {
  readonly db: AppDatabase;
  /** Instructions SQL émises depuis la dernière remise à zéro (`statements.length = 0`). */
  readonly statements: string[];
}

export async function pgliteMessageHarness(): Promise<PostgresMessageHarness> {
  const client = await migratedPglite();
  const statements: string[] = [];
  const db = drizzle({
    client,
    schema,
    logger: {
      logQuery: (query) => {
        statements.push(query);
      },
    },
  });
  await db
    .insert(schema.users)
    .values(
      [ana, bob, cleo, eve].map(({ id, name }) => ({ id, name, email: `${id}@famille.example` })),
    );
  const transact: Transact = (work) => db.transaction(work);
  return {
    db,
    statements,
    messages: createDrizzleMessageStore(db),
    groups: createDrizzleGroupStore(db, transact),
    dispose: () => client.close(),
  };
}

export const messageHarnesses: Record<string, () => Promise<MessageHarness>> = {
  mémoire: memoryHarness,
  'Postgres (Drizzle + migrations)': pgliteMessageHarness,
};

const SEEDED_AT = new Date('2026-11-16T08:00:00.000Z');
const LINK_EXPIRY = new Date('2026-11-23T08:00:00.000Z');

let linkSeq = 0;

/** Un lien neuf par appel : réadhérer après un départ passe par un nouveau lien. */
export async function joinGroup(
  groups: GroupStore,
  group: GroupId,
  owner: GroupMemberIdentity,
  member: GroupMemberIdentity,
): Promise<void> {
  linkSeq += 1;
  const tokenHash = String(linkSeq).padStart(43, 'L');
  const issued = await groups.issueInvitation(group, owner.id, {
    tokenHash,
    at: SEEDED_AT,
    expiresAt: LINK_EXPIRY,
  });
  assert(issued.kind === 'done', 'lien d’invitation refusé');
  const joined = await groups.join(tokenHash, member, SEEDED_AT);
  assert(joined.kind === 'joined', `adhésion de ${member.name} refusée`);
}

export async function leaveGroup(
  groups: GroupStore,
  group: GroupId,
  member: GroupMemberIdentity,
): Promise<void> {
  const left = await groups.leave(group, member.id);
  assert(left.kind === 'left', `départ de ${member.name} refusé`);
}

export interface MessagingWorld {
  readonly martin: GroupId;
  readonly jeudi: GroupId;
}

/** Famille Martin : Ana (propriétaire) et Cléo, Ève partie ; Bob possède « Amis du jeudi », sans Ana. */
export async function seedMessaging(groups: GroupStore): Promise<MessagingWorld> {
  const martin = await createdGroup(groups, ana, 'Famille Martin');
  const jeudi = await createdGroup(groups, bob, 'Amis du jeudi');
  await joinGroup(groups, martin, ana, cleo);
  await joinGroup(groups, martin, ana, eve);
  await leaveGroup(groups, martin, eve);
  return { martin, jeudi };
}

export interface MessagesScene extends TestApp {
  readonly db: AppDatabase;
  readonly groups: GroupStore;
  readonly messages: MessageStore;
  readonly dispose: () => Promise<void>;
}

/** Authentification, groupes et messagerie sur la même base : les adhésions visent de vrais comptes. */
export async function messagesScene(clock: Clock): Promise<MessagesScene> {
  const harness = await pgliteHarness();
  assert(harness.database.kind === 'drizzle', 'base Drizzle attendue');
  const { db } = harness.database;
  const groups = createDrizzleGroupStore(db, (work) => db.transaction(work));
  const messages = createDrizzleMessageStore(db);
  const testApp = buildTestApp({ clock, groups, messages }, { database: harness.database });
  return { ...testApp, db, groups, messages, dispose: harness.dispose };
}

export interface CitationScene extends MessagesScene {
  readonly recipes: RecipeStore;
  /** Instructions SQL émises depuis la dernière remise à zéro (`statements.length = 0`). */
  readonly statements: string[];
}

/** Messagerie, groupes, recettes et authentification sur la même base, instructions journalisées. */
export async function citationScene(clock: Clock): Promise<CitationScene> {
  const client = await migratedPglite();
  const statements: string[] = [];
  const db = drizzle({
    client,
    schema,
    logger: {
      logQuery: (query) => {
        statements.push(query);
      },
    },
  });
  const transact: Transact = (work) => db.transaction(work);
  const groups = createDrizzleGroupStore(db, transact);
  const messages = createDrizzleMessageStore(db);
  const recipes = createDrizzleStore(db, transact);
  const testApp = buildTestApp(
    { clock, groups, messages, store: recipes },
    { database: { kind: 'drizzle', db } },
  );
  return {
    ...testApp,
    db,
    groups,
    messages,
    recipes,
    statements,
    dispose: () => client.close(),
  };
}

export const conversationsPath = '/api/conversations';

export const conversationMessagesPath = (id: string, query = '') =>
  `${conversationsPath}/${encodeURIComponent(id)}/messages${query === '' ? '' : `?${query}`}`;

export const conversationMessagePath = (id: string, messageId: string) =>
  `${conversationsPath}/${encodeURIComponent(id)}/messages/${encodeURIComponent(messageId)}`;

export const conversationListPath = (query = '') =>
  `${conversationsPath}${query === '' ? '' : `?${query}`}`;

export const conversationReadPath = (id: string) =>
  `${conversationsPath}/${encodeURIComponent(id)}/read`;

export const unreadMessagesPath = '/api/messages/unread';

export interface SeededCorrespondence {
  readonly conversationId: string;
  readonly correspondentName: string;
  readonly body: string;
  readonly sentAt: string;
}

/**
 * Conversations posées en base, une par correspondant, chacune avec un message du correspondant,
 * de la plus récente à la plus ancienne : la liste se lit sans groupe commun ni débit.
 */
export async function seedCorrespondences(
  db: AppDatabase,
  viewerId: string,
  count: number,
  newestAt: Date,
): Promise<readonly SeededCorrespondence[]> {
  const viewer = UserIdSchema.parse(viewerId);
  const seeded: SeededCorrespondence[] = [];
  for (let index = 1; index <= count; index++) {
    const correspondent = UserIdSchema.parse(`user-corr-${String(index).padStart(2, '0')}`);
    const pair = pairOf(viewer, correspondent);
    assert(pair, 'paire attendue');
    const conversationId = randomUUID();
    const sentAt = new Date(newestAt.getTime() - (index - 1) * 1000);
    const correspondentName = `Correspondant ${String(index)}`;
    const body = `Message du correspondant ${String(index)}`;
    await db.insert(schema.users).values({
      id: correspondent,
      name: correspondentName,
      email: `${correspondent}@famille.example`,
    });
    await db.insert(schema.conversations).values({
      id: conversationId,
      userLow: pair.low,
      userHigh: pair.high,
      createdAt: sentAt,
    });
    await db.insert(schema.messages).values({
      id: randomUUID(),
      conversationId,
      senderId: correspondent,
      body,
      createdAt: sentAt,
    });
    seeded.push({ conversationId, correspondentName, body, sentAt: sentAt.toISOString() });
  }
  return seeded;
}

export async function openConversation(session: TestSession, recipientId: string): Promise<string> {
  const res = await session.request(conversationsPath, jsonRequest('POST', { recipientId }));
  assert(res.status === 200, `ouverture de conversation refusée (${String(res.status)})`);
  return z.object({ id: z.string() }).parse(await res.json()).id;
}

const SentSchema = z.object({ item: z.object({ id: z.string() }) });

export async function sendMessage(
  session: TestSession,
  id: string,
  body: string,
  recipeId: string | null = null,
): Promise<string> {
  const res = await session.request(
    conversationMessagesPath(id),
    jsonRequest('POST', { body, recipeId }),
  );
  assert(res.status === 201, `envoi refusé (${String(res.status)})`);
  return SentSchema.parse(await res.json()).item.id;
}
