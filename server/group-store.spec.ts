import type { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { UserIdSchema } from './auth/auth-service.js';
import { createDrizzleGroupStore } from './db/drizzle-group-store.js';
import type { AppDatabase } from './db/drizzle-store.js';
import * as schema from './db/schema.js';
import type { Transact } from './db/transactions.js';
import {
  createInMemoryGroupStore,
  type GroupId,
  GroupIdSchema,
  type GroupMemberIdentity,
  type GroupStore,
} from './groups/group-store.js';
import { aCreateGroupInput } from './testing/group-builder.js';
import { migratedPglite } from './testing/pglite.js';

const ana: GroupMemberIdentity = { id: UserIdSchema.parse('user-ana'), name: 'Ana' };
const bob: GroupMemberIdentity = { id: UserIdSchema.parse('user-bob'), name: 'Bob' };
const dan: GroupMemberIdentity = { id: UserIdSchema.parse('user-dan'), name: 'Dan' };

const UNKNOWN_GROUP: GroupId = GroupIdSchema.parse('6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const atMinute = (minute: number) => new Date(Date.UTC(2026, 10, 14, 9, minute, 0, 123));

const isoAtMinute = (minute: number) => atMinute(minute).toISOString();

interface GroupHarness {
  readonly groups: GroupStore;
  readonly dispose: () => Promise<void>;
}

async function seededPglite(): Promise<{ client: PGlite; db: AppDatabase }> {
  const client = await migratedPglite();
  const db = drizzle({ client, schema });
  await db.insert(schema.users).values([
    { id: ana.id, name: ana.name, email: 'ana@famille.example' },
    { id: bob.id, name: bob.name, email: 'bob@famille.example' },
    { id: dan.id, name: dan.name, email: 'dan@famille.example' },
  ]);
  return { client, db };
}

async function pgliteHarness(): Promise<GroupHarness> {
  const { client, db } = await seededPglite();
  return {
    groups: createDrizzleGroupStore(db, (work) => db.transaction(work)),
    dispose: () => client.close(),
  };
}

const memoryHarness = (): Promise<GroupHarness> =>
  Promise.resolve({ groups: createInMemoryGroupStore(), dispose: () => Promise.resolve() });

const harnesses: Record<string, () => Promise<GroupHarness>> = {
  mémoire: memoryHarness,
  'Postgres (Drizzle + migrations)': pgliteHarness,
};

describe.each(Object.entries(harnesses))('GroupStore — %s', (_name, makeHarness) => {
  let harness: GroupHarness;
  let groups: GroupStore;

  const createAt = async (owner: GroupMemberIdentity, minute: number, name = 'Famille Martin') => {
    const outcome = await groups.create(owner, aCreateGroupInput({ name }), atMinute(minute));
    assert(outcome.kind === 'created', `création refusée (${outcome.kind})`);
    return outcome.group;
  };

  const createMany = async (owner: GroupMemberIdentity, count: number) => {
    for (let index = 0; index < count; index++) {
      await createAt(owner, index, `Groupe ${String(index + 1)}`);
    }
  };

  beforeEach(async () => {
    harness = await makeHarness();
    groups = harness.groups;
  });

  afterEach(async () => {
    await harness.dispose();
  });

  it('crée un groupe dont la créatrice est propriétaire et seule membre, datée de l’horloge', async () => {
    const outcome = await groups.create(
      ana,
      aCreateGroupInput({ name: 'Famille Martin', description: 'Les recettes du dimanche' }),
      atMinute(30),
    );

    assert(outcome.kind === 'created', `création refusée (${outcome.kind})`);
    expect(outcome.group).toEqual({
      id: expect.stringMatching(UUID) as unknown,
      name: 'Famille Martin',
      description: 'Les recettes du dimanche',
      members: [{ id: ana.id, name: 'Ana', role: 'owner', joinedAt: isoAtMinute(30) }],
      invitation: null,
    });
    expect(await groups.getForMember(outcome.group.id, ana.id)).toEqual(outcome.group);
  });

  it('enregistre un groupe sans description', async () => {
    const outcome = await groups.create(ana, aCreateGroupInput({ description: null }), atMinute(0));

    assert(outcome.kind === 'created', `création refusée (${outcome.kind})`);
    expect((await groups.getForMember(outcome.group.id, ana.id))?.description).toBeNull();
  });

  it('donne un identifiant distinct à chaque groupe', async () => {
    const first = await createAt(ana, 1);
    const second = await createAt(ana, 1);

    expect(first.id).not.toBe(second.id);
  });

  it('liste les groupes d’une personne avec le nombre de membres et son rôle, du plus récent au plus ancien', async () => {
    const early = await createAt(ana, 1, 'Famille Martin');
    const late = await createAt(ana, 30, 'Amis du jeudi');
    const middle = await createAt(ana, 12, 'Cousins');
    await createAt(bob, 40, 'Groupe de Bob');

    expect(await groups.listFor(ana.id)).toEqual([
      { id: late.id, name: 'Amis du jeudi', memberCount: 1, role: 'owner' },
      { id: middle.id, name: 'Cousins', memberCount: 1, role: 'owner' },
      { id: early.id, name: 'Famille Martin', memberCount: 1, role: 'owner' },
    ]);
  });

  it('classe d’abord le dernier groupe rejoint quand deux arrivées ont la même date', async () => {
    const first = await createAt(ana, 5, 'Premier');
    const second = await createAt(ana, 5, 'Second');

    expect((await groups.listFor(ana.id)).map((group) => group.id)).toEqual([second.id, first.id]);
  });

  it('rend une liste vide à une personne sans groupe', async () => {
    await createAt(ana, 1);

    expect(await groups.listFor(dan.id)).toEqual([]);
  });

  it('rend le détail aux seuls membres, et null à un étranger ou pour un groupe inconnu', async () => {
    const group = await createAt(ana, 1);

    expect(await groups.getForMember(group.id, ana.id)).toEqual(group);
    expect(await groups.getForMember(group.id, dan.id)).toBeNull();
    expect(await groups.getForMember(UNKNOWN_GROUP, ana.id)).toBeNull();
  });

  it('refuse un 11ᵉ groupe et accepte le 10ᵉ', async () => {
    await createMany(ana, 9);

    const tenth = await groups.create(ana, aCreateGroupInput({ name: 'Dixième' }), atMinute(50));
    const eleventh = await groups.create(ana, aCreateGroupInput({ name: 'Onzième' }), atMinute(51));

    expect(tenth.kind).toBe('created');
    expect(eleventh).toEqual({ kind: 'quota-reached' });
    const names = (await groups.listFor(ana.id)).map((group) => group.name);
    expect(names).toHaveLength(10);
    expect(names).not.toContain('Onzième');
  });

  it('laisse créer une autre personne quand une première a atteint son quota', async () => {
    await createMany(ana, 10);

    const outcome = await groups.create(bob, aCreateGroupInput(), atMinute(50));

    expect(outcome.kind).toBe('created');
  });

  it('n’accepte qu’une création sur deux simultanées au 10ᵉ groupe', async () => {
    await createMany(ana, 9);

    const outcomes = await Promise.all([
      groups.create(ana, aCreateGroupInput({ name: 'Concurrent A' }), atMinute(50)),
      groups.create(ana, aCreateGroupInput({ name: 'Concurrent B' }), atMinute(50)),
    ]);

    expect(outcomes.map((outcome) => outcome.kind).sort()).toEqual(['created', 'quota-reached']);
    expect(await groups.listFor(ana.id)).toHaveLength(10);
  });
});

describe('GroupStore — Postgres : écritures en transaction', () => {
  let client: PGlite;
  let db: AppDatabase;

  const rowCounts = async () => {
    const { rows } = await client.query(
      `SELECT (SELECT count(*)::int FROM groups) AS groups,
              (SELECT count(*)::int FROM group_members) AS members`,
    );
    return rows;
  };

  beforeEach(async () => {
    ({ client, db } = await seededPglite());
  });

  afterEach(async () => {
    await client.close();
  });

  it('n’écrit rien hors de la transaction : sans transaction disponible, la création échoue sans trace', async () => {
    const unavailable: Transact = () => Promise.reject(new Error('transaction indisponible'));
    const groups = createDrizzleGroupStore(db, unavailable);

    await expect(groups.create(ana, aCreateGroupInput(), atMinute(0))).rejects.toThrow(
      'transaction indisponible',
    );
    expect(await rowCounts()).toEqual([{ groups: 0, members: 0 }]);
  });

  it('crée le groupe et l’adhésion de sa propriétaire dans une même transaction : une annulation n’en laisse rien', async () => {
    const rolledBack: Transact = (work) =>
      db.transaction(async (tx) => {
        await work(tx);
        throw new Error('annulée après le travail');
      });
    const groups = createDrizzleGroupStore(db, rolledBack);

    await expect(groups.create(ana, aCreateGroupInput(), atMinute(0))).rejects.toThrow(
      'annulée après le travail',
    );
    expect(await rowCounts()).toEqual([{ groups: 0, members: 0 }]);
  });

  it('lit la liste et le détail sans ouvrir de transaction', async () => {
    const created = await createDrizzleGroupStore(db, (work) => db.transaction(work)).create(
      ana,
      aCreateGroupInput({ name: 'Famille Martin' }),
      atMinute(0),
    );
    assert(created.kind === 'created', `création refusée (${created.kind})`);
    const readOnly = createDrizzleGroupStore(db, () =>
      Promise.reject(new Error('aucune transaction attendue pour une lecture')),
    );

    expect(await readOnly.listFor(ana.id)).toEqual([
      { id: created.group.id, name: 'Famille Martin', memberCount: 1, role: 'owner' },
    ]);
    expect(await readOnly.getForMember(created.group.id, ana.id)).toEqual(created.group);
  });
});
