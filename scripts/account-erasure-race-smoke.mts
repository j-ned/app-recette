import { Pool } from 'pg';
import { and, eq, like, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import * as z from 'zod';
import { UserIdSchema } from '../server/auth/auth-service.js';
import { createDatabase } from '../server/db/client.js';
import { createDrizzleGroupStore } from '../server/db/drizzle-group-store.js';
import { groupMembers, groups, users } from '../server/db/schema.js';
import { poolTransactions } from '../server/db/transactions.js';
import type { GroupId, GroupMemberIdentity } from '../server/groups/group-store.js';
import { newInvitationToken } from '../server/groups/invitation-token.js';
import { redactedFor, requiredDatabaseUrl } from './database-url.mjs';

const databaseUrl = requiredDatabaseUrl('éprouver la barrière d’effacement de compte');
const redacted = redactedFor(databaseUrl);

const db = createDatabase(databaseUrl);
const store = createDrizzleGroupStore(db, poolTransactions(db));

const ITERATIONS = 20;
const LOCK_WAIT_PROBES = 50;
const LOCK_WAIT_PROBE_MS = 100;

const runTag = randomUUID().slice(0, 8);
const runPrefix = `smoke-erasure-${runTag}`;
const groupPrefix = `smoke-${runTag}-`;

function assertThat(condition: boolean, label: string): asserts condition {
  if (!condition) throw new Error(`Écart : ${label}`);
  console.info(`ok  ${label}`);
}

const accountOf = (name: string): GroupMemberIdentity => ({
  id: UserIdSchema.parse(`${runPrefix}-${name}`),
  name,
});

async function insertAccounts(accounts: readonly GroupMemberIdentity[]): Promise<void> {
  await db
    .insert(users)
    .values(accounts.map(({ id, name }) => ({ id, name, email: `${id}@smoke.invalid` })));
}

async function groupWithLink(owner: GroupMemberIdentity, name: string) {
  const created = await store.create(owner, { name, description: null }, new Date());
  if (created.kind !== 'created') throw new Error(`Écart : création refusée (${created.kind})`);
  const { hash } = newInvitationToken();
  const at = new Date();
  const issued = await store.issueInvitation(created.group.id, owner.id, {
    tokenHash: hash,
    expiresAt: new Date(at.getTime() + 60 * 60 * 1000),
    at,
  });
  if (issued.kind !== 'done') throw new Error(`Écart : lien refusé (${issued.kind})`);
  return { groupId: created.group.id, hash };
}

const membersOf = async (groupId: GroupId) =>
  db
    .select({ userId: groupMembers.userId, role: groupMembers.role })
    .from(groupMembers)
    .where(eq(groupMembers.groupId, groupId))
    .orderBy(groupMembers.seq);

/** Un groupe sans membre est aussi sans propriétaire : un seul compte couvre les deux invariants. */
const ownerlessGroupsNamed = (namePrefix: string): Promise<number> =>
  db.$count(
    groups,
    and(
      like(groups.name, `${namePrefix}%`),
      sql`NOT EXISTS (SELECT 1 FROM ${groupMembers} WHERE ${groupMembers.groupId} = ${groups.id} AND ${groupMembers.role} = 'owner')`,
    ),
  );

const WaitersSchema = z.array(z.object({ waiting: z.number().int() })).length(1);

/** Transactions qui attendent le verrou de quota de `userId` (clé `bigint` répartie sur `classid`/`objid`). */
async function quotaLockWaitersOf(pool: Pool, userId: string): Promise<number> {
  const result = await pool.query(
    `WITH quota AS (SELECT hashtextextended('group-quota:' || $1, 0) AS key)
     SELECT count(*)::int AS waiting
     FROM pg_locks, quota
     WHERE locktype = 'advisory' AND NOT granted AND objsubid = 1
       AND classid = ((quota.key >> 32) & 4294967295)::oid
       AND objid = (quota.key & 4294967295)::oid`,
    [userId],
  );
  return WaitersSchema.parse(result.rows)[0]?.waiting ?? 0;
}

const ForeignKeyViolationSchema = z.object({ code: z.literal('23503') });

/** Une adhésion ou création qui arrive après la suppression du compte échoue sur sa clé étrangère. */
function isForeignKeyViolation(error: unknown): boolean {
  const cause = error instanceof Error ? error.cause : undefined;
  return [error, cause].some((value) => ForeignKeyViolationSchema.safeParse(value).success);
}

/** Une transaction de `join` en cours tient le verrou de quota d'Ève : `leaveAll` doit l'attendre. */
async function proveLockWait(): Promise<void> {
  const ana = accountOf('det-ana');
  const bob = accountOf('det-bob');
  const eve = accountOf('det-eve');
  await insertAccounts([ana, bob, eve]);
  const family = await groupWithLink(ana, `${groupPrefix}famille-det`);
  const notebook = await groupWithLink(eve, `${groupPrefix}carnet-det`);
  const bobJoined = await store.join(notebook.hash, bob, new Date());
  assertThat(bobJoined.kind === 'joined', 'Bob membre du carnet d’Ève');

  const pool = new Pool({ connectionString: databaseUrl });
  pool.on('error', (error: Error) => {
    console.error('Essai : connexion perdue', { message: redacted(error) });
  });
  try {
    const holder = await pool.connect();
    await holder.query('BEGIN');
    await holder.query(`SELECT pg_advisory_xact_lock(hashtextextended('group-quota:' || $1, 0))`, [
      eve.id,
    ]);
    await holder.query(
      `INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES ($1, $2, 'member', now())`,
      [family.groupId, eve.id],
    );
    let settled = false;
    const isSettled = () => settled;
    const erasure = store.leaveAll(eve.id, new Date()).finally(() => {
      settled = true;
    });
    let committed = false;
    try {
      let waiting = 0;
      for (let probe = 0; probe < LOCK_WAIT_PROBES && waiting === 0 && !isSettled(); probe += 1) {
        await sleep(LOCK_WAIT_PROBE_MS);
        waiting = await quotaLockWaitersOf(pool, eve.id);
      }
      assertThat(
        waiting === 1 && !isSettled(),
        'l’effacement attend le verrou de quota tenu (pg_locks)',
      );
      await holder.query('COMMIT');
      committed = true;
    } finally {
      if (!committed) {
        await holder.query('ROLLBACK');
        // L'effacement libéré se termine avant le nettoyage : aucune écriture concurrente avec lui.
        await Promise.allSettled([erasure]);
      }
      holder.release();
    }
    await erasure;
  } finally {
    await pool.end();
  }

  assertThat(
    (await db.$count(groupMembers, eq(groupMembers.userId, eve.id))) === 0,
    'l’adhésion validée pendant l’attente est quittée par l’effacement',
  );
  const notebookMembers = await membersOf(notebook.groupId);
  assertThat(
    notebookMembers.length === 1 &&
      notebookMembers[0]?.userId === bob.id &&
      notebookMembers[0].role === 'owner',
    'le carnet d’Ève est transmis à Bob',
  );
  const familyMembers = await membersOf(family.groupId);
  assertThat(
    familyMembers.length === 1 && familyMembers[0]?.role === 'owner',
    'Famille garde Ana pour seule propriétaire',
  );
  const lateCreation = await store.create(
    eve,
    { name: `${groupPrefix}tardif-det`, description: null },
    new Date(),
  );
  assertThat(lateCreation.kind === 'account-closing', 'une création après la barrière est refusée');
}

/** Effacement d'Ève suivi de la suppression du compte, en concurrence avec son adhésion, sa création et le départ d'Ana. */
async function raceOnce(iteration: number): Promise<readonly string[]> {
  const ana = accountOf(`race-${String(iteration)}-ana`);
  const eve = accountOf(`race-${String(iteration)}-eve`);
  await insertAccounts([ana, eve]);
  const family = await groupWithLink(ana, `${groupPrefix}famille-${String(iteration)}`);

  const outcomes = await Promise.allSettled([
    (async () => {
      await store.leaveAll(eve.id, new Date());
      await db.delete(users).where(eq(users.id, eve.id));
      return 'erased';
    })(),
    store.join(family.hash, eve, new Date()).then(({ kind }) => `join:${kind}`),
    store
      .create(
        eve,
        { name: `${groupPrefix}carnet-${String(iteration)}`, description: null },
        new Date(),
      )
      .then(({ kind }) => `create:${kind}`),
    store.leave(family.groupId, ana.id).then(({ kind }) => `leave:${kind}`),
  ]);
  return outcomes.map((outcome) => {
    if (outcome.status === 'fulfilled') return outcome.value;
    if (isForeignKeyViolation(outcome.reason)) return 'refusé:compte-supprimé';
    throw outcome.reason;
  });
}

async function proveRaces(): Promise<void> {
  const seen = new Map<string, number>();
  for (let iteration = 0; iteration < ITERATIONS; iteration += 1) {
    const kinds = await raceOnce(iteration);
    for (const kind of kinds) seen.set(kind, (seen.get(kind) ?? 0) + 1);
    const ownerless = await ownerlessGroupsNamed(groupPrefix);
    if (ownerless !== 0) {
      throw new Error(
        `Écart : itération ${String(iteration)}, ${String(ownerless)} groupe(s) sans propriétaire ou sans membre (${kinds.join(' + ')})`,
      );
    }
  }
  const summary = [...seen].map(([kind, n]) => `${kind}×${String(n)}`).join(', ');
  console.info(
    `ok  ${String(ITERATIONS)} entrelacements, aucun groupe sans propriétaire ni sans membre (${summary})`,
  );
}

async function reportExistingOwnerless(): Promise<void> {
  const ownerless = await ownerlessGroupsNamed('');
  if (ownerless === 0) console.info('ok  aucun groupe sans propriétaire dans les données copiées');
  else
    console.warn(
      `Alerte : ${String(ownerless)} groupe(s) sans propriétaire dans les données copiées`,
    );
}

async function cleanUp(): Promise<void> {
  // Adhésions, liens et barrières partent par cascade avec les groupes et les comptes.
  await db.delete(groups).where(like(groups.name, `${groupPrefix}%`));
  await db.delete(users).where(like(users.id, `${runPrefix}-%`));
  const leftovers =
    (await db.$count(users, like(users.id, `${runPrefix}-%`))) +
    (await db.$count(groups, like(groups.name, `${groupPrefix}%`)));
  assertThat(leftovers === 0, 'données de test supprimées');
}

console.info(`Éprouve la barrière d’effacement de compte (préfixe ${runPrefix})`);
try {
  await reportExistingOwnerless();
  await proveLockWait();
  await proveRaces();
  console.info('Barrière d’effacement : conforme');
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
