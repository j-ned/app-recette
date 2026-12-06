import { eq, like } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { UserIdSchema } from '../server/auth/auth-service.js';
import { createDatabase } from '../server/db/client.js';
import { createDrizzleGroupStore } from '../server/db/drizzle-group-store.js';
import { createDrizzleMessageStore } from '../server/db/drizzle-message-store.js';
import { groups, users } from '../server/db/schema.js';
import { poolTransactions } from '../server/db/transactions.js';
import type { GroupId, GroupMemberIdentity } from '../server/groups/group-store.js';
import { newInvitationToken } from '../server/groups/invitation-token.js';

// Pas de dotenv : un `.env` local pointant une base partagée ne doit jamais être écrit par mégarde.
const databaseUrl = z.url({ protocol: /^postgres(ql)?$/ }).parse(process.env['DATABASE_URL'], {
  error: () => 'DATABASE_URL (postgresql://…) est requise',
});
const password = decodeURIComponent(new URL(databaseUrl).password);

/** Un message d'erreur du driver ne doit jamais faire fuir l'URL ni le mot de passe dans les logs. */
const redacted = (error: unknown): string => {
  const describe = (value: unknown): string =>
    value instanceof Error ? `${value.name}: ${value.message}` : String(value);
  const message =
    error instanceof Error && error.cause !== undefined
      ? `${describe(error)}\ncause : ${describe(error.cause)}`
      : describe(error);
  const withoutUrl = message.replaceAll(databaseUrl, '[DATABASE_URL]');
  return password ? withoutUrl.replaceAll(password, '[secret]') : withoutUrl;
};

const db = createDatabase(databaseUrl);
const groupStore = createDrizzleGroupStore(db, poolTransactions(db));
const messages = createDrizzleMessageStore(db);

const runPrefix = `smoke-messages-${randomUUID()}`;
const account = (name: string): GroupMemberIdentity => ({
  id: UserIdSchema.parse(`${runPrefix}-${name}`),
  name,
});
const ana = account('ana');
const cleo = account('cleo');
const bob = account('bob');

function assertThat(condition: boolean, label: string): asserts condition {
  if (!condition) throw new Error(`Écart : ${label}`);
  console.info(`ok  ${label}`);
}

let createdGroupId: GroupId | undefined;

async function prove(): Promise<void> {
  await db
    .insert(users)
    .values([ana, cleo, bob].map(({ id, name }) => ({ id, name, email: `${id}@smoke.invalid` })));

  const at = new Date();
  const created = await groupStore.create(ana, { name: 'Smoke messages', description: null }, at);
  if (created.kind !== 'created') throw new Error(`Écart : groupe refusé (${created.kind})`);
  const groupId = created.group.id;
  createdGroupId = groupId;
  const { hash } = newInvitationToken();
  await groupStore.issueInvitation(groupId, ana.id, {
    tokenHash: hash,
    expiresAt: new Date(at.getTime() + 60 * 60 * 1000),
    at,
  });
  const joined = await groupStore.join(hash, cleo, new Date());
  if (joined.kind !== 'joined') throw new Error(`Écart : adhésion refusée (${joined.kind})`);

  assertThat(
    (await messages.open(ana.id, bob.id, new Date())).kind === 'unavailable',
    'écrire à une personne sans groupe commun est refusé',
  );

  const opened = await Promise.all([
    messages.open(ana.id, cleo.id, new Date()),
    messages.open(cleo.id, ana.id, new Date()),
  ]);
  const [first, second] = opened;
  if (first.kind !== 'opened' || second.kind !== 'opened') {
    throw new Error('Écart : ouverture refusée entre co-membres');
  }
  assertThat(first.id === second.id, 'deux ouvertures simultanées donnent la même conversation');
  const id = first.id;

  const sent = await messages.send(id, ana.id, { body: 'Bonjour', recipeId: null }, new Date());
  if (!sent) throw new Error('Écart : envoi refusé entre co-membres');
  const thread = await messages.page(id, cleo.id, { after: null, limit: 30 });
  assertThat(thread.items.length === 1, 'le message envoyé est relu par le correspondant');
  assertThat(
    (await messages.page(id, bob.id, { after: null, limit: 30 })).items.length === 0,
    'un non-participant ne lit rien',
  );

  const inbox = await messages.list(cleo.id, { after: null, limit: 20 });
  assertThat(inbox.items[0]?.unread === true, 'la conversation apparaît non lue dans la liste');
  assertThat((await messages.unreadCount(cleo.id)).count === 1, 'un message non lu au compteur');
  assertThat(await messages.markRead(id, cleo.id, new Date()), 'marquage lu accepté');
  assertThat((await messages.unreadCount(cleo.id)).count === 0, 'plus aucun non-lu après lecture');

  assertThat(
    (await messages.remove(id, sent.id, cleo.id)).kind === 'not-author',
    'seul l’auteur supprime son message',
  );
  assertThat(
    (await messages.remove(id, sent.id, ana.id)).kind === 'removed',
    'l’auteur supprime son message',
  );

  const left = await groupStore.leave(groupId, cleo.id);
  assertThat(left.kind === 'left', 'départ du dernier groupe commun');
  assertThat(
    (await messages.header(id, ana.id))?.canWrite === false,
    'la conversation passe en lecture seule',
  );
  assertThat(
    (await messages.send(id, ana.id, { body: 'Encore', recipeId: null }, new Date())) === null,
    'envoi refusé en lecture seule',
  );

  // Seuils à l'époque Unix : éprouve le SQL de la purge sans rien effacer sur la copie de la prod.
  const epoch = new Date(0);
  const report = await messages.purge({ messagesBefore: epoch, emptyConversationsBefore: epoch });
  assertThat(report.messages === 0 && report.conversations === 0, 'purge exécutée sans effet');

  await messages.eraseParticipant(ana.id);
  assertThat((await messages.header(id, cleo.id)) === null, 'compte effacé : conversation effacée');
}

async function cleanUp(): Promise<void> {
  // Conversations, messages et adhésions partent par cascade avec les comptes et le groupe.
  if (createdGroupId) await db.delete(groups).where(eq(groups.id, createdGroupId));
  await db.delete(users).where(like(users.id, `${runPrefix}-%`));
  const leftovers = await db.$count(users, like(users.id, `${runPrefix}-%`));
  assertThat(leftovers === 0, 'données de test supprimées');
}

console.info(`Éprouve la messagerie (préfixe ${runPrefix})`);
try {
  await prove();
  console.info('Messagerie : conforme');
} catch (error) {
  console.error(redacted(error));
  process.exitCode = 1;
} finally {
  try {
    await cleanUp();
  } catch (error) {
    console.error(`Nettoyage incomplet : ${redacted(error)}`);
    process.exitCode = 1;
  } finally {
    await db.$client.end();
  }
}
