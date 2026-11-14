import { and, eq, like } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { GROUP_MAX_MEMBERS } from '../src/app/core/models/group.model.js';
import { UserIdSchema } from '../server/auth/auth-service.js';
import { createDatabase } from '../server/db/client.js';
import { createDrizzleGroupStore } from '../server/db/drizzle-group-store.js';
import { groupInvitations, groupMembers, groups, users } from '../server/db/schema.js';
import { neonTransactions } from '../server/db/transactions.js';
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
  // Drizzle enveloppe l'erreur du driver : la cause porte le diagnostic utile.
  const message =
    error instanceof Error && error.cause !== undefined
      ? `${describe(error)}\ncause : ${describe(error.cause)}`
      : describe(error);
  const withoutUrl = message.replaceAll(databaseUrl, '[DATABASE_URL]');
  return password ? withoutUrl.replaceAll(password, '[secret]') : withoutUrl;
};

const db = createDatabase(databaseUrl);
const store = createDrizzleGroupStore(db, neonTransactions(databaseUrl));

const runPrefix = `smoke-groups-${randomUUID()}`;
const accounts: readonly GroupMemberIdentity[] = Array.from(
  { length: GROUP_MAX_MEMBERS + 1 },
  (_, index) => ({
    id: UserIdSchema.parse(`${runPrefix}-${String(index).padStart(2, '0')}`),
    name: `Smoke ${String(index)}`,
  }),
);

function assertThat(condition: boolean, label: string): asserts condition {
  if (!condition) throw new Error(`Écart : ${label}`);
  console.info(`ok  ${label}`);
}

const memberCountOf = async (groupId: GroupId): Promise<number> =>
  db.$count(groupMembers, eq(groupMembers.groupId, groupId));

let createdGroupId: GroupId | undefined;

async function prove(): Promise<void> {
  const [owner, ...others] = accounts;
  const racers = others.slice(-2);
  const joiners = others.slice(0, -2);
  const [heir] = joiners;
  const [latecomer] = racers;
  if (!owner || !heir || !latecomer || racers.length !== 2) {
    throw new Error('Écart : comptes de test manquants');
  }

  await db
    .insert(users)
    .values(accounts.map(({ id, name }) => ({ id, name, email: `${id}@smoke.invalid` })));
  console.info(`ok  ${String(accounts.length)} comptes de test insérés`);

  const at = new Date();
  const created = await store.create(owner, { name: 'Smoke transactions', description: null }, at);
  if (created.kind !== 'created') throw new Error(`Écart : création refusée (${created.kind})`);
  const groupId = created.group.id;
  createdGroupId = groupId;
  console.info('ok  groupe créé par le 1er compte');

  const { hash } = newInvitationToken();
  const issued = await store.issueInvitation(groupId, owner.id, {
    tokenHash: hash,
    expiresAt: new Date(at.getTime() + 60 * 60 * 1000),
    at,
  });
  assertThat(issued.kind === 'done', 'lien émis par le propriétaire');

  for (const member of joiners) {
    const joined = await store.join(hash, member, new Date());
    if (joined.kind !== 'joined') throw new Error(`Écart : adhésion refusée (${joined.kind})`);
  }
  assertThat(
    (await memberCountOf(groupId)) === GROUP_MAX_MEMBERS - 1,
    `${String(joiners.length)} adhésions séquentielles, ${String(GROUP_MAX_MEMBERS - 1)} membres`,
  );

  const raceOutcomes = await Promise.all(
    racers.map((member) => store.join(hash, member, new Date())),
  );
  const kinds = raceOutcomes.map(({ kind }) => kind).sort();
  assertThat(
    kinds.length === 2 && kinds[0] === 'group-full' && kinds[1] === 'joined',
    `deux adhésions simultanées pour la dernière place : ${kinds.join(' + ')}`,
  );
  assertThat(
    (await memberCountOf(groupId)) === GROUP_MAX_MEMBERS,
    `${String(GROUP_MAX_MEMBERS)} membres en base, pas un de plus`,
  );

  const left = await store.leave(groupId, owner.id);
  assertThat(
    left.kind === 'transferred' && left.to === heir.id,
    'départ du propriétaire : propriété transmise au plus ancien membre',
  );
  const owners = await db.$count(
    groupMembers,
    and(eq(groupMembers.groupId, groupId), eq(groupMembers.role, 'owner')),
  );
  assertThat(owners === 1, 'un seul propriétaire en base');
  const detail = await store.getForMember(groupId, heir.id);
  assertThat(
    detail?.members.find(({ id }) => id === heir.id)?.role === 'owner' &&
      detail.invitation === null,
    'l’héritier est propriétaire et le groupe n’a plus de lien',
  );
  assertThat(
    (await db.$count(groupInvitations, eq(groupInvitations.groupId, groupId))) === 0,
    'aucun lien restant en base',
  );
  assertThat(
    (await store.previewInvitation(hash, latecomer.id, new Date())).kind === 'invalid',
    'l’ancien lien ne mène plus nulle part',
  );
}

async function cleanUp(): Promise<void> {
  // Adhésions et lien partent par cascade avec le groupe et les comptes.
  if (createdGroupId) await db.delete(groups).where(eq(groups.id, createdGroupId));
  await db.delete(users).where(like(users.id, `${runPrefix}-%`));
  const leftovers = await db.$count(users, like(users.id, `${runPrefix}-%`));
  assertThat(leftovers === 0, 'données de test supprimées');
}

console.info(`Éprouve les transactions des groupes (préfixe ${runPrefix})`);
try {
  await prove();
  console.info('Transactions des groupes : conformes');
} catch (error) {
  console.error(redacted(error));
  process.exitCode = 1;
} finally {
  try {
    await cleanUp();
  } catch (error) {
    console.error(`Nettoyage incomplet : ${redacted(error)}`);
    process.exitCode = 1;
  }
}
