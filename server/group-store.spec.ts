import type { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import type { UpdateGroupInput } from '../src/app/core/models/group.model.js';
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
const cleo: GroupMemberIdentity = { id: UserIdSchema.parse('user-cleo'), name: 'Cléo' };
const crowd: readonly GroupMemberIdentity[] = Array.from({ length: 28 }, (_, index) => ({
  id: UserIdSchema.parse(`user-crowd-${String(index + 1)}`),
  name: `Membre ${String(index + 1)}`,
}));
const latecomer: GroupMemberIdentity = {
  id: UserIdSchema.parse('user-crowd-29'),
  name: 'Membre 29',
};

const UNKNOWN_GROUP: GroupId = GroupIdSchema.parse('6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const atMinute = (minute: number) => new Date(Date.UTC(2026, 10, 14, 9, minute, 0, 123));

const isoAtMinute = (minute: number) => atMinute(minute).toISOString();

const DAY_MS = 86_400_000;

// Empreintes fictives de 43 caractères : le store ne reçoit jamais le jeton brut.
const LINK_A = 'A'.repeat(43);
const LINK_B = 'B'.repeat(43);
const LINK_C = 'C'.repeat(43);
const UNKNOWN_LINK = 'Z'.repeat(43);

const linkAt = (tokenHash: string, minute: number, days = 7) => ({
  tokenHash,
  at: atMinute(minute),
  expiresAt: new Date(atMinute(minute).getTime() + days * DAY_MS),
});

const expiryOf = (minute: number, days = 7) =>
  new Date(atMinute(minute).getTime() + days * DAY_MS).toISOString();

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
    { id: cleo.id, name: cleo.name, email: 'cleo@famille.example' },
    ...[...crowd, latecomer].map(({ id, name }) => ({
      id,
      name,
      email: `${id}@famille.example`,
    })),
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

  const issue = async (
    groupId: GroupId,
    owner: GroupMemberIdentity,
    tokenHash: string,
    minute: number,
    days = 7,
  ) => {
    expect(
      await groups.issueInvitation(groupId, owner.id, linkAt(tokenHash, minute, days)),
    ).toEqual({ kind: 'done' });
  };

  const joinAt = (tokenHash: string, member: GroupMemberIdentity, minute: number) =>
    groups.join(tokenHash, member, atMinute(minute));

  const fillWith = async (tokenHash: string, members: readonly GroupMemberIdentity[]) => {
    for (const member of members) {
      expect((await joinAt(tokenHash, member, 5)).kind).toBe('joined');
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

  it('émet un lien dont l’expiration figure au détail du groupe', async () => {
    const group = await createAt(ana, 0);

    const outcome = await groups.issueInvitation(group.id, ana.id, linkAt(LINK_A, 10, 30));

    expect(outcome).toEqual({ kind: 'done' });
    expect((await groups.getForMember(group.id, ana.id))?.invitation).toEqual({
      expiresAt: expiryOf(10, 30),
    });
  });

  it('refuse d’émettre ou de révoquer un lien à un membre, à un étranger et pour un groupe inconnu, sans toucher au lien', async () => {
    const group = await createAt(ana, 0);
    await issue(group.id, ana, LINK_A, 1);
    await joinAt(LINK_A, bob, 2);

    const outcomes = [
      await groups.issueInvitation(group.id, bob.id, linkAt(LINK_B, 3)),
      await groups.revokeInvitation(group.id, bob.id),
      await groups.issueInvitation(group.id, dan.id, linkAt(LINK_B, 3)),
      await groups.revokeInvitation(group.id, dan.id),
      await groups.issueInvitation(UNKNOWN_GROUP, ana.id, linkAt(LINK_B, 3)),
      await groups.revokeInvitation(UNKNOWN_GROUP, ana.id),
    ];

    expect(outcomes).toEqual([
      { kind: 'not-owner' },
      { kind: 'not-owner' },
      { kind: 'not-found' },
      { kind: 'not-found' },
      { kind: 'not-found' },
      { kind: 'not-found' },
    ]);
    expect(await groups.previewInvitation(LINK_A, dan.id, atMinute(4))).toEqual({
      kind: 'invited',
      groupName: 'Famille Martin',
      memberCount: 2,
    });
    expect(await groups.previewInvitation(LINK_B, dan.id, atMinute(4))).toEqual({
      kind: 'invalid',
    });
  });

  it('remplace le lien actif par un nouveau : l’ancien ne permet plus d’adhérer', async () => {
    const group = await createAt(ana, 0);
    await issue(group.id, ana, LINK_A, 1);

    await issue(group.id, ana, LINK_B, 2, 1);

    expect(await groups.previewInvitation(LINK_A, bob.id, atMinute(3))).toEqual({
      kind: 'invalid',
    });
    expect(await joinAt(LINK_A, bob, 3)).toEqual({ kind: 'invalid' });
    expect(await joinAt(LINK_B, cleo, 3)).toEqual({ kind: 'joined', groupId: group.id });
    expect((await groups.getForMember(group.id, ana.id))?.invitation).toEqual({
      expiresAt: expiryOf(2, 1),
    });
  });

  it('révoque le lien, qui ne permet plus d’adhérer, et révoque sans effet un groupe sans lien', async () => {
    const group = await createAt(ana, 0);
    await issue(group.id, ana, LINK_A, 1);

    const revoked = await groups.revokeInvitation(group.id, ana.id);
    const revokedAgain = await groups.revokeInvitation(group.id, ana.id);

    expect([revoked, revokedAgain]).toEqual([{ kind: 'done' }, { kind: 'done' }]);
    expect(await joinAt(LINK_A, bob, 2)).toEqual({ kind: 'invalid' });
    expect((await groups.getForMember(group.id, ana.id))?.invitation).toBeNull();
  });

  it('refuse un lien à l’instant exact de son expiration et l’accepte une milliseconde avant', async () => {
    const group = await createAt(ana, 0);
    await issue(group.id, ana, LINK_A, 0, 1);
    const expiry = new Date(atMinute(0).getTime() + DAY_MS);
    const justBefore = new Date(expiry.getTime() - 1);

    expect(await groups.previewInvitation(LINK_A, bob.id, expiry)).toEqual({ kind: 'invalid' });
    expect(await groups.join(LINK_A, bob, expiry)).toEqual({ kind: 'invalid' });
    expect(await groups.previewInvitation(LINK_A, bob.id, justBefore)).toEqual({
      kind: 'invited',
      groupName: 'Famille Martin',
      memberCount: 1,
    });
    expect(await groups.join(LINK_A, bob, justBefore)).toEqual({
      kind: 'joined',
      groupId: group.id,
    });
  });

  it('refuse un lien inconnu', async () => {
    const group = await createAt(ana, 0);
    await issue(group.id, ana, LINK_A, 1);

    expect(await groups.previewInvitation(UNKNOWN_LINK, bob.id, atMinute(2))).toEqual({
      kind: 'invalid',
    });
    expect(await joinAt(UNKNOWN_LINK, bob, 2)).toEqual({ kind: 'invalid' });
    expect(await groups.listFor(bob.id)).toEqual([]);
  });

  it('montre le groupe à une personne invitée sans la faire adhérer, et signale à un membre qu’il en fait partie', async () => {
    const group = await createAt(ana, 0, 'Famille Martin');
    await issue(group.id, ana, LINK_A, 1);

    const forDan = await groups.previewInvitation(LINK_A, dan.id, atMinute(2));
    const forAna = await groups.previewInvitation(LINK_A, ana.id, atMinute(2));

    expect(forDan).toEqual({ kind: 'invited', groupName: 'Famille Martin', memberCount: 1 });
    expect(forAna).toEqual({ kind: 'member', groupId: group.id, groupName: 'Famille Martin' });
    expect(await groups.listFor(dan.id)).toEqual([]);
  });

  it('fait adhérer une personne par un lien valide, après les membres existants', async () => {
    const group = await createAt(ana, 0, 'Famille Martin');
    await issue(group.id, ana, LINK_A, 1);

    const bobJoined = await joinAt(LINK_A, bob, 10);
    const cleoJoined = await joinAt(LINK_A, cleo, 20);

    expect([bobJoined, cleoJoined]).toEqual([
      { kind: 'joined', groupId: group.id },
      { kind: 'joined', groupId: group.id },
    ]);
    expect(await groups.getForMember(group.id, cleo.id)).toEqual({
      id: group.id,
      name: 'Famille Martin',
      description: 'Les recettes du dimanche',
      members: [
        { id: ana.id, name: 'Ana', role: 'owner', joinedAt: isoAtMinute(0) },
        { id: bob.id, name: 'Bob', role: 'member', joinedAt: isoAtMinute(10) },
        { id: cleo.id, name: 'Cléo', role: 'member', joinedAt: isoAtMinute(20) },
      ],
      invitation: { expiresAt: expiryOf(1) },
    });
    expect(await groups.listFor(bob.id)).toEqual([
      { id: group.id, name: 'Famille Martin', memberCount: 3, role: 'member' },
    ]);
  });

  it('range les membres par ordre d’arrivée, même arrivés à la même milliseconde', async () => {
    const group = await createAt(ana, 0);
    await issue(group.id, ana, LINK_A, 1);

    await joinAt(LINK_A, cleo, 10);
    await joinAt(LINK_A, bob, 10);

    expect((await groups.getForMember(group.id, ana.id))?.members.map((m) => m.name)).toEqual([
      'Ana',
      'Cléo',
      'Bob',
    ]);
  });

  it('ne crée aucun doublon pour un membre qui rouvre le lien', async () => {
    const group = await createAt(ana, 0);
    await issue(group.id, ana, LINK_A, 1);
    await joinAt(LINK_A, bob, 10);

    const bobAgain = await joinAt(LINK_A, bob, 20);
    const anaOwnLink = await joinAt(LINK_A, ana, 20);

    expect([bobAgain, anaOwnLink]).toEqual([
      { kind: 'already-member', groupId: group.id },
      { kind: 'already-member', groupId: group.id },
    ]);
    expect((await groups.getForMember(group.id, ana.id))?.members).toEqual([
      { id: ana.id, name: 'Ana', role: 'owner', joinedAt: isoAtMinute(0) },
      { id: bob.id, name: 'Bob', role: 'member', joinedAt: isoAtMinute(10) },
    ]);
  });

  it('accepte le 30ᵉ membre et refuse le 31ᵉ, sans refuser un membre qui rouvre le lien', async () => {
    const group = await createAt(ana, 0);
    await issue(group.id, ana, LINK_A, 1);
    await fillWith(LINK_A, crowd);

    const thirtieth = await joinAt(LINK_A, latecomer, 30);
    const thirtyFirst = await joinAt(LINK_A, dan, 31);
    const returning = await joinAt(LINK_A, latecomer, 32);

    expect([thirtieth, thirtyFirst, returning]).toEqual([
      { kind: 'joined', groupId: group.id },
      { kind: 'group-full' },
      { kind: 'already-member', groupId: group.id },
    ]);
    expect((await groups.getForMember(group.id, ana.id))?.members).toHaveLength(30);
    expect(await groups.listFor(dan.id)).toEqual([]);
  });

  it('accepte le 10ᵉ groupe d’une personne par un lien et refuse le 11ᵉ', async () => {
    await createMany(dan, 9);
    const anaGroup = await createAt(ana, 20, 'Famille Martin');
    const bobGroup = await createAt(bob, 20, 'Amis du jeudi');
    await issue(anaGroup.id, ana, LINK_A, 21);
    await issue(bobGroup.id, bob, LINK_B, 21);

    const tenth = await joinAt(LINK_A, dan, 22);
    const eleventh = await joinAt(LINK_B, dan, 23);

    expect([tenth, eleventh]).toEqual([
      { kind: 'joined', groupId: anaGroup.id },
      { kind: 'quota-reached' },
    ]);
    expect(await groups.listFor(dan.id)).toHaveLength(10);
    expect((await groups.getForMember(bobGroup.id, bob.id))?.members).toHaveLength(1);
  });

  it('compte les groupes rejoints dans le quota de création', async () => {
    await createMany(dan, 9);
    const group = await createAt(ana, 20);
    await issue(group.id, ana, LINK_A, 21);
    await joinAt(LINK_A, dan, 22);

    const outcome = await groups.create(dan, aCreateGroupInput({ name: 'Onzième' }), atMinute(23));

    expect(outcome).toEqual({ kind: 'quota-reached' });
  });

  it('n’accepte qu’une adhésion sur deux simultanées au 30ᵉ membre', async () => {
    const group = await createAt(ana, 0);
    await issue(group.id, ana, LINK_A, 1);
    await fillWith(LINK_A, crowd);

    const outcomes = await Promise.all([joinAt(LINK_A, latecomer, 30), joinAt(LINK_A, dan, 30)]);

    expect(outcomes.map((outcome) => outcome.kind).sort()).toEqual(['group-full', 'joined']);
    expect((await groups.getForMember(group.id, ana.id))?.members).toHaveLength(30);
  });

  it('n’accepte qu’une adhésion sur deux simultanées au 10ᵉ groupe d’une personne', async () => {
    await createMany(dan, 9);
    const anaGroup = await createAt(ana, 20, 'Famille Martin');
    const bobGroup = await createAt(bob, 20, 'Amis du jeudi');
    await issue(anaGroup.id, ana, LINK_A, 21);
    await issue(bobGroup.id, bob, LINK_B, 21);

    const outcomes = await Promise.all([joinAt(LINK_A, dan, 22), joinAt(LINK_B, dan, 22)]);

    expect(outcomes.map((outcome) => outcome.kind).sort()).toEqual(['joined', 'quota-reached']);
    expect(await groups.listFor(dan.id)).toHaveLength(10);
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

  const familyWithLink = async () => {
    const group = await createAt(ana, 0, 'Famille Martin');
    await issue(group.id, ana, LINK_A, 1);
    expect(await joinAt(LINK_A, bob, 10)).toEqual({ kind: 'joined', groupId: group.id });
    expect(await joinAt(LINK_A, cleo, 20)).toEqual({ kind: 'joined', groupId: group.id });
    return group.id;
  };

  describe('quitter, retirer, transmettre la propriété', () => {
    it('un membre quitte le groupe ; les autres restent, le lien aussi', async () => {
      const groupId = await familyWithLink();

      const outcome = await groups.leave(groupId, bob.id);

      expect(outcome).toEqual({ kind: 'left' });
      expect(await groups.getForMember(groupId, bob.id)).toBeNull();
      expect(await groups.listFor(bob.id)).toEqual([]);
      expect(await groups.getForMember(groupId, ana.id)).toEqual({
        id: groupId,
        name: 'Famille Martin',
        description: 'Les recettes du dimanche',
        members: [
          { id: ana.id, name: 'Ana', role: 'owner', joinedAt: isoAtMinute(0) },
          { id: cleo.id, name: 'Cléo', role: 'member', joinedAt: isoAtMinute(20) },
        ],
        invitation: { expiresAt: expiryOf(1) },
      });
    });

    it('la propriétaire qui part transmet la propriété au plus ancien membre restant', async () => {
      const groupId = await familyWithLink();

      const outcome = await groups.leave(groupId, ana.id);

      expect(outcome).toEqual({ kind: 'transferred', to: bob.id });
      expect((await groups.getForMember(groupId, bob.id))?.members).toEqual([
        { id: bob.id, name: 'Bob', role: 'owner', joinedAt: isoAtMinute(10) },
        { id: cleo.id, name: 'Cléo', role: 'member', joinedAt: isoAtMinute(20) },
      ]);
      expect(await groups.listFor(bob.id)).toEqual([
        { id: groupId, name: 'Famille Martin', memberCount: 2, role: 'owner' },
      ]);
      expect(await groups.listFor(ana.id)).toEqual([]);
    });

    it('transmet la propriété par ordre d’arrivée, même arrivés à la même milliseconde', async () => {
      const group = await createAt(ana, 0);
      await issue(group.id, ana, LINK_A, 1);
      await joinAt(LINK_A, cleo, 10);
      await joinAt(LINK_A, bob, 10);

      const outcome = await groups.leave(group.id, ana.id);

      expect(outcome).toEqual({ kind: 'transferred', to: cleo.id });
      expect(
        (await groups.getForMember(group.id, bob.id))?.members.map((m) => [m.name, m.role]),
      ).toEqual([
        ['Cléo', 'owner'],
        ['Bob', 'member'],
      ]);
    });

    it('supprime le lien d’invitation quand la propriété change de main', async () => {
      const groupId = await familyWithLink();

      await groups.leave(groupId, ana.id);

      expect((await groups.getForMember(groupId, bob.id))?.invitation).toBeNull();
      expect(await groups.previewInvitation(LINK_A, dan.id, atMinute(30))).toEqual({
        kind: 'invalid',
      });
      expect(await joinAt(LINK_A, dan, 30)).toEqual({ kind: 'invalid' });
      expect(await groups.listFor(dan.id)).toEqual([]);
    });

    it('laisse le nouveau propriétaire inviter et retirer', async () => {
      const groupId = await familyWithLink();
      await groups.leave(groupId, ana.id);

      const outcomes = [
        await groups.issueInvitation(groupId, bob.id, linkAt(LINK_B, 30)),
        await groups.removeMember(groupId, bob.id, cleo.id),
      ];

      expect(outcomes).toEqual([{ kind: 'done' }, { kind: 'removed' }]);
      expect(await joinAt(LINK_B, dan, 31)).toEqual({ kind: 'joined', groupId });
    });

    it('supprime le groupe quand son dernier membre part, avec son lien', async () => {
      const group = await createAt(ana, 0);
      await issue(group.id, ana, LINK_A, 1);

      const outcome = await groups.leave(group.id, ana.id);

      expect(outcome).toEqual({ kind: 'group-deleted' });
      expect(await groups.getForMember(group.id, ana.id)).toBeNull();
      expect(await groups.listFor(ana.id)).toEqual([]);
      expect(await groups.previewInvitation(LINK_A, dan.id, atMinute(2))).toEqual({
        kind: 'invalid',
      });
      expect(await joinAt(LINK_A, dan, 2)).toEqual({ kind: 'invalid' });
    });

    it('rend not-found à un étranger, pour un groupe inconnu et à qui est déjà parti, sans rien changer', async () => {
      const groupId = await familyWithLink();
      expect(await groups.leave(groupId, cleo.id)).toEqual({ kind: 'left' });

      const outcomes = [
        await groups.leave(groupId, dan.id),
        await groups.leave(UNKNOWN_GROUP, ana.id),
        await groups.leave(groupId, cleo.id),
      ];

      expect(outcomes).toEqual([
        { kind: 'not-found' },
        { kind: 'not-found' },
        { kind: 'not-found' },
      ]);
      expect((await groups.getForMember(groupId, ana.id))?.members.map((m) => m.name)).toEqual([
        'Ana',
        'Bob',
      ]);
    });

    it('libère une place dans le quota de qui quitte un groupe', async () => {
      await createMany(dan, 9);
      const group = await createAt(ana, 20);
      await issue(group.id, ana, LINK_A, 21);
      await joinAt(LINK_A, dan, 22);
      expect(await groups.leave(group.id, dan.id)).toEqual({ kind: 'left' });

      const outcome = await groups.create(
        dan,
        aCreateGroupInput({ name: 'Dixième' }),
        atMinute(23),
      );

      expect(outcome.kind).toBe('created');
    });

    it('le propriétaire retire un membre, qui perd l’accès ; le lien reste actif', async () => {
      const groupId = await familyWithLink();

      const outcome = await groups.removeMember(groupId, ana.id, bob.id);

      expect(outcome).toEqual({ kind: 'removed' });
      expect(await groups.getForMember(groupId, bob.id)).toBeNull();
      expect(await groups.listFor(bob.id)).toEqual([]);
      expect(await groups.getForMember(groupId, ana.id)).toEqual({
        id: groupId,
        name: 'Famille Martin',
        description: 'Les recettes du dimanche',
        members: [
          { id: ana.id, name: 'Ana', role: 'owner', joinedAt: isoAtMinute(0) },
          { id: cleo.id, name: 'Cléo', role: 'member', joinedAt: isoAtMinute(20) },
        ],
        invitation: { expiresAt: expiryOf(1) },
      });
    });

    it('un membre ne retire personne, le propriétaire ne se retire pas lui-même, et un étranger ou une cible hors du groupe rendent not-found', async () => {
      const groupId = await familyWithLink();

      const outcomes = [
        await groups.removeMember(groupId, bob.id, cleo.id),
        await groups.removeMember(groupId, bob.id, ana.id),
        await groups.removeMember(groupId, ana.id, ana.id),
        await groups.removeMember(groupId, dan.id, bob.id),
        await groups.removeMember(groupId, ana.id, dan.id),
        await groups.removeMember(UNKNOWN_GROUP, ana.id, bob.id),
      ];

      expect(outcomes).toEqual([
        { kind: 'not-owner' },
        { kind: 'not-owner' },
        { kind: 'owner-target' },
        { kind: 'not-found' },
        { kind: 'not-found' },
        { kind: 'not-found' },
      ]);
      expect((await groups.getForMember(groupId, ana.id))?.members).toEqual([
        { id: ana.id, name: 'Ana', role: 'owner', joinedAt: isoAtMinute(0) },
        { id: bob.id, name: 'Bob', role: 'member', joinedAt: isoAtMinute(10) },
        { id: cleo.id, name: 'Cléo', role: 'member', joinedAt: isoAtMinute(20) },
      ]);
    });

    it('deux départs simultanés (propriétaire et plus ancien membre) laissent un seul propriétaire, membre du groupe', async () => {
      const groupId = await familyWithLink();

      const outcomes = await Promise.all([
        groups.leave(groupId, ana.id),
        groups.leave(groupId, bob.id),
      ]);

      expect([
        [
          { kind: 'transferred', to: bob.id },
          { kind: 'transferred', to: cleo.id },
        ],
        [{ kind: 'transferred', to: cleo.id }, { kind: 'left' }],
      ]).toContainEqual(outcomes);
      expect(await groups.getForMember(groupId, cleo.id)).toEqual({
        id: groupId,
        name: 'Famille Martin',
        description: 'Les recettes du dimanche',
        members: [{ id: cleo.id, name: 'Cléo', role: 'owner', joinedAt: isoAtMinute(20) }],
        invitation: null,
      });
    });

    it('deux départs simultanés des deux seuls membres suppriment le groupe', async () => {
      const group = await createAt(ana, 0);
      await issue(group.id, ana, LINK_A, 1);
      await joinAt(LINK_A, bob, 10);

      const outcomes = await Promise.all([
        groups.leave(group.id, ana.id),
        groups.leave(group.id, bob.id),
      ]);

      expect([
        [{ kind: 'transferred', to: bob.id }, { kind: 'group-deleted' }],
        [{ kind: 'group-deleted' }, { kind: 'left' }],
      ]).toContainEqual(outcomes);
      expect(await groups.listFor(ana.id)).toEqual([]);
      expect(await groups.listFor(bob.id)).toEqual([]);
      expect(await joinAt(LINK_A, dan, 20)).toEqual({ kind: 'invalid' });
    });
  });

  describe('modifier, supprimer, quitter tous ses groupes', () => {
    const familyMembers = [
      { id: ana.id, name: 'Ana', role: 'owner', joinedAt: isoAtMinute(0) },
      { id: bob.id, name: 'Bob', role: 'member', joinedAt: isoAtMinute(10) },
      { id: cleo.id, name: 'Cléo', role: 'member', joinedAt: isoAtMinute(20) },
    ];

    it('le propriétaire renomme le groupe et change sa description ; membres et lien restent', async () => {
      const groupId = await familyWithLink();

      const outcome = await groups.update(groupId, ana.id, {
        name: 'Famille Martin-Durand',
        description: 'Le dimanche midi',
      });

      const renamed = {
        id: groupId,
        name: 'Famille Martin-Durand',
        description: 'Le dimanche midi',
        members: familyMembers,
        invitation: { expiresAt: expiryOf(1) },
      };
      expect(outcome).toEqual({ kind: 'done', value: renamed });
      expect(await groups.getForMember(groupId, bob.id)).toEqual(renamed);
      expect(await groups.listFor(cleo.id)).toEqual([
        { id: groupId, name: 'Famille Martin-Durand', memberCount: 3, role: 'member' },
      ]);
    });

    it.each<{ label: string; patch: UpdateGroupInput; name: string; description: string | null }>([
      {
        label: 'le nom seul',
        patch: { name: 'Cousins' },
        name: 'Cousins',
        description: 'Les recettes du dimanche',
      },
      {
        label: 'la description seule',
        patch: { description: 'Le dimanche midi' },
        name: 'Famille Martin',
        description: 'Le dimanche midi',
      },
      {
        label: 'le retrait de la description',
        patch: { description: null },
        name: 'Famille Martin',
        description: null,
      },
    ])(
      'ne change que ce que porte la modification : $label',
      async ({ patch, name, description }) => {
        const groupId = await familyWithLink();

        const outcome = await groups.update(groupId, ana.id, patch);

        expect(outcome).toMatchObject({ kind: 'done', value: { name, description } });
        expect(await groups.getForMember(groupId, cleo.id)).toEqual({
          id: groupId,
          name,
          description,
          members: familyMembers,
          invitation: { expiresAt: expiryOf(1) },
        });
      },
    );

    it('réserve la modification au propriétaire : not-owner pour un membre, not-found pour un étranger ou un groupe inconnu, sans rien changer', async () => {
      const groupId = await familyWithLink();
      const patch = { name: 'Détourné' };

      const outcomes = [
        await groups.update(groupId, bob.id, patch),
        await groups.update(groupId, dan.id, patch),
        await groups.update(UNKNOWN_GROUP, ana.id, patch),
      ];

      expect(outcomes).toEqual([
        { kind: 'not-owner' },
        { kind: 'not-found' },
        { kind: 'not-found' },
      ]);
      expect(await groups.getForMember(groupId, ana.id)).toMatchObject({
        name: 'Famille Martin',
        description: 'Les recettes du dimanche',
      });
    });

    it('le propriétaire supprime le groupe avec ses adhésions et son lien', async () => {
      const groupId = await familyWithLink();

      const outcome = await groups.remove(groupId, ana.id);

      expect(outcome).toEqual({ kind: 'done' });
      expect([
        await groups.getForMember(groupId, ana.id),
        await groups.getForMember(groupId, bob.id),
        await groups.getForMember(groupId, cleo.id),
      ]).toEqual([null, null, null]);
      expect([
        await groups.listFor(ana.id),
        await groups.listFor(bob.id),
        await groups.listFor(cleo.id),
      ]).toEqual([[], [], []]);
      expect(await groups.previewInvitation(LINK_A, dan.id, atMinute(30))).toEqual({
        kind: 'invalid',
      });
      expect(await joinAt(LINK_A, dan, 30)).toEqual({ kind: 'invalid' });
      expect(await groups.remove(groupId, ana.id)).toEqual({ kind: 'not-found' });
    });

    it('réserve la suppression au propriétaire : not-owner pour un membre, not-found pour un étranger ou un groupe inconnu, sans rien changer', async () => {
      const groupId = await familyWithLink();

      const outcomes = [
        await groups.remove(groupId, bob.id),
        await groups.remove(groupId, dan.id),
        await groups.remove(UNKNOWN_GROUP, ana.id),
      ];

      expect(outcomes).toEqual([
        { kind: 'not-owner' },
        { kind: 'not-found' },
        { kind: 'not-found' },
      ]);
      expect(await groups.getForMember(groupId, ana.id)).toEqual({
        id: groupId,
        name: 'Famille Martin',
        description: 'Les recettes du dimanche',
        members: familyMembers,
        invitation: { expiresAt: expiryOf(1) },
      });
    });

    /** Ana possède un groupe à trois et un groupe à elle seule, et a rejoint celui de Bob. */
    const anaEverywhere = async () => {
      const family = await familyWithLink();
      const alone = await createAt(ana, 30, 'Carnet d’Ana');
      await issue(alone.id, ana, LINK_C, 31);
      const bobs = await createAt(bob, 32, 'Amis du jeudi');
      await issue(bobs.id, bob, LINK_B, 33);
      expect(await joinAt(LINK_B, ana, 34)).toEqual({ kind: 'joined', groupId: bobs.id });
      expect(await joinAt(LINK_B, dan, 35)).toEqual({ kind: 'joined', groupId: bobs.id });
      return { family, bobs: bobs.id };
    };

    const stateAfterAna = async (family: GroupId, bobs: GroupId) => ({
      ana: await groups.listFor(ana.id),
      bob: await groups.listFor(bob.id),
      family: await groups.getForMember(family, bob.id),
      bobs: await groups.getForMember(bobs, bob.id),
      alone: await groups.previewInvitation(LINK_C, dan.id, atMinute(40)),
    });

    it('quitte tous les groupes d’un compte, en transmettant ou supprimant chacun, sans toucher aux groupes des autres', async () => {
      const { family, bobs } = await anaEverywhere();

      await groups.leaveAll(ana.id, atMinute(36));

      expect(await stateAfterAna(family, bobs)).toEqual({
        ana: [],
        bob: [
          { id: bobs, name: 'Amis du jeudi', memberCount: 2, role: 'owner' },
          { id: family, name: 'Famille Martin', memberCount: 2, role: 'owner' },
        ],
        family: {
          id: family,
          name: 'Famille Martin',
          description: 'Les recettes du dimanche',
          members: [
            { id: bob.id, name: 'Bob', role: 'owner', joinedAt: isoAtMinute(10) },
            { id: cleo.id, name: 'Cléo', role: 'member', joinedAt: isoAtMinute(20) },
          ],
          invitation: null,
        },
        bobs: {
          id: bobs,
          name: 'Amis du jeudi',
          description: 'Les recettes du dimanche',
          members: [
            { id: bob.id, name: 'Bob', role: 'owner', joinedAt: isoAtMinute(32) },
            { id: dan.id, name: 'Dan', role: 'member', joinedAt: isoAtMinute(35) },
          ],
          invitation: { expiresAt: expiryOf(33) },
        },
        alone: { kind: 'invalid' },
      });
    });

    it('recommence sans effet, et ne fait rien pour un compte sans groupe', async () => {
      const { family, bobs } = await anaEverywhere();
      await groups.leaveAll(ana.id, atMinute(36));
      const once = await stateAfterAna(family, bobs);

      await expect(groups.leaveAll(ana.id, atMinute(37))).resolves.toBeUndefined();
      await expect(groups.leaveAll(latecomer.id, atMinute(37))).resolves.toBeUndefined();

      expect(await stateAfterAna(family, bobs)).toEqual(once);
      expect(once.ana).toEqual([]);
    });
  });

  describe('compte en cours d’effacement', () => {
    const ERASURE_STARTED = atMinute(40);
    const BARRIER_MS = 10 * 60_000;
    const afterErasure = (ms: number) => new Date(ERASURE_STARTED.getTime() + ms);

    const familyOfAnaWithLink = async () => {
      const group = await createAt(ana, 0, 'Famille Martin');
      await issue(group.id, ana, LINK_A, 1);
      return group.id;
    };

    it('refuse la création à un compte dont l’effacement a commencé, sans rien écrire', async () => {
      await groups.leaveAll(dan.id, ERASURE_STARTED);

      const outcome = await groups.create(dan, aCreateGroupInput(), afterErasure(0));

      expect(outcome).toEqual({ kind: 'account-closing' });
      expect(await groups.listFor(dan.id)).toEqual([]);
    });

    it('refuse l’adhésion par un lien valide à un compte dont l’effacement a commencé, sans rien écrire', async () => {
      const family = await familyOfAnaWithLink();
      await groups.leaveAll(dan.id, ERASURE_STARTED);

      const outcome = await groups.join(LINK_A, dan, afterErasure(BARRIER_MS - 1));

      expect(outcome).toEqual({ kind: 'account-closing' });
      expect(await groups.listFor(dan.id)).toEqual([]);
      expect((await groups.getForMember(family, ana.id))?.members).toEqual([
        { id: ana.id, name: 'Ana', role: 'owner', joinedAt: isoAtMinute(0) },
      ]);
    });

    it('refuse la création jusqu’à la dernière milliseconde des dix minutes', async () => {
      await groups.leaveAll(dan.id, ERASURE_STARTED);

      const outcome = await groups.create(dan, aCreateGroupInput(), afterErasure(BARRIER_MS - 1));

      expect(outcome).toEqual({ kind: 'account-closing' });
    });

    it('accepte création et adhésion dix minutes après le début d’un effacement interrompu', async () => {
      const family = await familyOfAnaWithLink();
      await groups.leaveAll(dan.id, ERASURE_STARTED);

      const created = await groups.create(
        dan,
        aCreateGroupInput({ name: 'Carnet de Dan' }),
        afterErasure(BARRIER_MS),
      );
      const joined = await groups.join(LINK_A, dan, afterErasure(BARRIER_MS));

      expect([created.kind, joined]).toEqual(['created', { kind: 'joined', groupId: family }]);
      expect((await groups.listFor(dan.id)).map(({ name, role }) => ({ name, role }))).toEqual([
        { name: 'Famille Martin', role: 'member' },
        { name: 'Carnet de Dan', role: 'owner' },
      ]);
    });

    it('ne retient que le compte effacé : les autres créent et adhèrent', async () => {
      const family = await familyOfAnaWithLink();
      await groups.leaveAll(dan.id, ERASURE_STARTED);

      const created = await groups.create(
        bob,
        aCreateGroupInput({ name: 'Amis du jeudi' }),
        afterErasure(0),
      );
      const joined = await groups.join(LINK_A, cleo, afterErasure(0));

      expect([created.kind, joined]).toEqual(['created', { kind: 'joined', groupId: family }]);
    });

    it('une relance de l’effacement repart de sa propre date', async () => {
      const relaunch = 15 * 60_000;
      await groups.leaveAll(dan.id, ERASURE_STARTED);

      await expect(groups.leaveAll(dan.id, afterErasure(relaunch))).resolves.toBeUndefined();

      expect(
        await groups.create(dan, aCreateGroupInput(), afterErasure(relaunch + BARRIER_MS - 1)),
      ).toEqual({ kind: 'account-closing' });
      expect(
        (await groups.create(dan, aCreateGroupInput(), afterErasure(relaunch + BARRIER_MS))).kind,
      ).toBe('created');
    });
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

  const invitationHashes = async () =>
    (await client.query('SELECT token_hash FROM group_invitations')).rows;

  const memberCount = async () =>
    (await client.query('SELECT count(*)::int AS members FROM group_members')).rows;

  const groupWithLink = async () => {
    const writer = createDrizzleGroupStore(db, (work) => db.transaction(work));
    const created = await writer.create(ana, aCreateGroupInput(), atMinute(0));
    assert(created.kind === 'created', `création refusée (${created.kind})`);
    expect(await writer.issueInvitation(created.group.id, ana.id, linkAt(LINK_A, 1))).toEqual({
      kind: 'done',
    });
    return created.group.id;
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

  it('n’émet, ne révoque ni ne fait adhérer hors transaction : sans transaction disponible, rien ne change', async () => {
    const groupId = await groupWithLink();
    const unavailable: Transact = () => Promise.reject(new Error('transaction indisponible'));
    const groups = createDrizzleGroupStore(db, unavailable);

    await expect(groups.issueInvitation(groupId, ana.id, linkAt(LINK_B, 2))).rejects.toThrow(
      'transaction indisponible',
    );
    await expect(groups.revokeInvitation(groupId, ana.id)).rejects.toThrow(
      'transaction indisponible',
    );
    await expect(groups.join(LINK_A, bob, atMinute(2))).rejects.toThrow('transaction indisponible');
    expect(await invitationHashes()).toEqual([{ token_hash: LINK_A }]);
    expect(await memberCount()).toEqual([{ members: 1 }]);
  });

  it('une adhésion ou une émission annulée après le travail ne laisse aucune trace', async () => {
    const groupId = await groupWithLink();
    const rolledBack: Transact = (work) =>
      db.transaction(async (tx) => {
        await work(tx);
        throw new Error('annulée après le travail');
      });
    const groups = createDrizzleGroupStore(db, rolledBack);

    await expect(groups.join(LINK_A, bob, atMinute(2))).rejects.toThrow('annulée après le travail');
    await expect(groups.issueInvitation(groupId, ana.id, linkAt(LINK_B, 2))).rejects.toThrow(
      'annulée après le travail',
    );
    expect(await invitationHashes()).toEqual([{ token_hash: LINK_A }]);
    expect(await memberCount()).toEqual([{ members: 1 }]);
  });

  const familyOfThree = async () => {
    const writer = createDrizzleGroupStore(db, (work) => db.transaction(work));
    const groupId = await groupWithLink();
    expect((await writer.join(LINK_A, bob, atMinute(10))).kind).toBe('joined');
    expect((await writer.join(LINK_A, cleo, atMinute(20))).kind).toBe('joined');
    return groupId;
  };

  const membersByArrival = async () =>
    (await client.query('SELECT user_id, role FROM group_members ORDER BY seq')).rows;

  const groupTables = async () => {
    const { rows } = await client.query(
      `SELECT (SELECT count(*)::int FROM groups) AS groups,
              (SELECT count(*)::int FROM group_members) AS members,
              (SELECT count(*)::int FROM group_invitations) AS invitations`,
    );
    return rows;
  };

  const familyRows = [
    { user_id: ana.id, role: 'owner' },
    { user_id: bob.id, role: 'member' },
    { user_id: cleo.id, role: 'member' },
  ];

  it('ne quitte ni ne retire hors transaction : sans transaction disponible, rien ne change', async () => {
    const groupId = await familyOfThree();
    const unavailable: Transact = () => Promise.reject(new Error('transaction indisponible'));
    const groups = createDrizzleGroupStore(db, unavailable);

    await expect(groups.leave(groupId, ana.id)).rejects.toThrow('transaction indisponible');
    await expect(groups.removeMember(groupId, ana.id, bob.id)).rejects.toThrow(
      'transaction indisponible',
    );
    expect(await membersByArrival()).toEqual(familyRows);
    expect(await invitationHashes()).toEqual([{ token_hash: LINK_A }]);
  });

  it('transmet la propriété en une seule transaction : une annulation laisse propriétaire, membres et lien intacts', async () => {
    const groupId = await familyOfThree();
    const rolledBack: Transact = (work) =>
      db.transaction(async (tx) => {
        await work(tx);
        throw new Error('annulée après le travail');
      });
    const groups = createDrizzleGroupStore(db, rolledBack);

    await expect(groups.leave(groupId, ana.id)).rejects.toThrow('annulée après le travail');
    await expect(groups.removeMember(groupId, ana.id, bob.id)).rejects.toThrow(
      'annulée après le travail',
    );
    expect(await membersByArrival()).toEqual(familyRows);
    expect(await invitationHashes()).toEqual([{ token_hash: LINK_A }]);
  });

  it('supprime le groupe du dernier membre en une seule transaction : une annulation le laisse entier', async () => {
    const groupId = await groupWithLink();
    const rolledBack: Transact = (work) =>
      db.transaction(async (tx) => {
        await work(tx);
        throw new Error('annulée après le travail');
      });

    await expect(createDrizzleGroupStore(db, rolledBack).leave(groupId, ana.id)).rejects.toThrow(
      'annulée après le travail',
    );
    expect(await groupTables()).toEqual([{ groups: 1, members: 1, invitations: 1 }]);
  });

  it('efface le groupe, ses adhésions et son lien quand le dernier membre part', async () => {
    const groupId = await groupWithLink();
    const groups = createDrizzleGroupStore(db, (work) => db.transaction(work));

    expect(await groups.leave(groupId, ana.id)).toEqual({ kind: 'group-deleted' });
    expect(await groupTables()).toEqual([{ groups: 0, members: 0, invitations: 0 }]);
  });

  const groupFields = async () => (await client.query('SELECT name, description FROM groups')).rows;

  it('ne modifie, ne supprime ni ne quitte tous ses groupes hors transaction : sans transaction disponible, rien ne change', async () => {
    const groupId = await familyOfThree();
    const unavailable: Transact = () => Promise.reject(new Error('transaction indisponible'));
    const groups = createDrizzleGroupStore(db, unavailable);

    await expect(groups.update(groupId, ana.id, { name: 'Détourné' })).rejects.toThrow(
      'transaction indisponible',
    );
    await expect(groups.remove(groupId, ana.id)).rejects.toThrow('transaction indisponible');
    await expect(groups.leaveAll(ana.id, atMinute(40))).rejects.toThrow('transaction indisponible');
    expect(await groupFields()).toEqual([
      { name: 'Famille Martin', description: 'Les recettes du dimanche' },
    ]);
    expect(await membersByArrival()).toEqual(familyRows);
    expect(await invitationHashes()).toEqual([{ token_hash: LINK_A }]);
  });

  it('une modification ou une suppression annulée après le travail laisse le groupe entier', async () => {
    const groupId = await familyOfThree();
    const rolledBack: Transact = (work) =>
      db.transaction(async (tx) => {
        await work(tx);
        throw new Error('annulée après le travail');
      });
    const groups = createDrizzleGroupStore(db, rolledBack);

    await expect(groups.update(groupId, ana.id, { name: 'Détourné' })).rejects.toThrow(
      'annulée après le travail',
    );
    await expect(groups.remove(groupId, ana.id)).rejects.toThrow('annulée après le travail');
    expect(await groupFields()).toEqual([
      { name: 'Famille Martin', description: 'Les recettes du dimanche' },
    ]);
    expect(await groupTables()).toEqual([{ groups: 1, members: 3, invitations: 1 }]);
  });

  it('efface le groupe supprimé, ses adhésions et son lien', async () => {
    const groupId = await familyOfThree();
    const groups = createDrizzleGroupStore(db, (work) => db.transaction(work));

    expect(await groups.remove(groupId, ana.id)).toEqual({ kind: 'done' });
    expect(await groupTables()).toEqual([{ groups: 0, members: 0, invitations: 0 }]);
  });

  it('quitte chaque groupe dans sa propre transaction : un effacement interrompu se termine à la relance', async () => {
    await familyOfThree();
    const writer = createDrizzleGroupStore(db, (work) => db.transaction(work));
    const alone = await writer.create(
      ana,
      aCreateGroupInput({ name: 'Carnet d’Ana' }),
      atMinute(30),
    );
    assert(alone.kind === 'created', `création refusée (${alone.kind})`);
    let calls = 0;
    const lostOnSecondGroup: Transact = (work) => {
      calls += 1;
      return calls === 3 ? Promise.reject(new Error('connexion perdue')) : db.transaction(work);
    };
    const membershipsOfAna = async () =>
      (
        await client.query(
          'SELECT count(*)::int AS memberships FROM group_members WHERE user_id = $1',
          [ana.id],
        )
      ).rows;

    await expect(
      createDrizzleGroupStore(db, lostOnSecondGroup).leaveAll(ana.id, atMinute(40)),
    ).rejects.toThrow('connexion perdue');
    expect(await membershipsOfAna()).toEqual([{ memberships: 1 }]);

    await writer.leaveAll(ana.id, atMinute(41));

    expect(await membershipsOfAna()).toEqual([{ memberships: 0 }]);
    expect(await membersByArrival()).toEqual([
      { user_id: bob.id, role: 'owner' },
      { user_id: cleo.id, role: 'member' },
    ]);
    expect(await groupTables()).toEqual([{ groups: 1, members: 2, invitations: 0 }]);
  });

  const loggedQueries = () => {
    const queries: { readonly sql: string; readonly params: readonly unknown[] }[] = [];
    const logged: AppDatabase = drizzle({
      client,
      schema,
      logger: {
        logQuery: (query, params) => {
          queries.push({ sql: query, params });
        },
      },
    });
    const indexOf = (pattern: RegExp, param?: string) =>
      queries.findIndex(
        (query) => pattern.test(query.sql) && (param === undefined || query.params.includes(param)),
      );
    return {
      groups: createDrizzleGroupStore(logged, (work) => logged.transaction(work)),
      queries,
      indexOf,
    };
  };

  const QUOTA_LOCK = /pg_advisory_xact_lock\(hashtextextended\('group-quota:'/;
  const BARRIER_WRITE = /insert into "account_erasures"/i;
  const BARRIER_READ = /from "account_erasures"/i;

  const barriers = async () =>
    (await client.query('SELECT user_id, started_at FROM account_erasures ORDER BY user_id')).rows;

  it('pose la barrière d’effacement datée sous le verrou de quota du compte, avant de lire ses adhésions', async () => {
    await familyOfThree();
    const { groups, indexOf } = loggedQueries();

    await groups.leaveAll(ana.id, atMinute(40));

    const lock = indexOf(QUOTA_LOCK, ana.id);
    const barrier = indexOf(BARRIER_WRITE);
    const memberships = indexOf(
      /from "group_members" where "group_members"."user_id" = \$1/i,
      ana.id,
    );
    expect(lock).toBeGreaterThanOrEqual(0);
    expect([lock < barrier, barrier < memberships]).toEqual([true, true]);
    expect(await barriers()).toEqual([{ user_id: ana.id, started_at: atMinute(40) }]);
  });

  it('valide la barrière avant de quitter le premier groupe : un effacement interrompu la laisse posée', async () => {
    await familyOfThree();
    let calls = 0;
    const lostOnFirstGroup: Transact = (work) => {
      calls += 1;
      return calls === 2 ? Promise.reject(new Error('connexion perdue')) : db.transaction(work);
    };

    await expect(
      createDrizzleGroupStore(db, lostOnFirstGroup).leaveAll(ana.id, atMinute(40)),
    ).rejects.toThrow('connexion perdue');

    expect(await barriers()).toEqual([{ user_id: ana.id, started_at: atMinute(40) }]);
    expect(await membersByArrival()).toEqual(familyRows);
    const writer = createDrizzleGroupStore(db, (work) => db.transaction(work));
    expect(await writer.create(ana, aCreateGroupInput(), atMinute(41))).toEqual({
      kind: 'account-closing',
    });
  });

  it('relit la barrière après le verrou de quota et avant toute écriture, dans la création comme dans l’adhésion', async () => {
    await groupWithLink();
    const { groups, indexOf, queries } = loggedQueries();

    expect((await groups.create(bob, aCreateGroupInput(), atMinute(5))).kind).toBe('created');
    const creation = {
      lock: indexOf(QUOTA_LOCK, bob.id),
      read: indexOf(BARRIER_READ, bob.id),
      write: indexOf(/insert into "groups"/i),
    };
    queries.length = 0;
    expect((await groups.join(LINK_A, cleo, atMinute(6))).kind).toBe('joined');
    const adhesion = {
      lock: indexOf(QUOTA_LOCK, cleo.id),
      read: indexOf(BARRIER_READ, cleo.id),
      write: indexOf(/insert into "group_members"/i),
    };

    expect(
      [creation, adhesion].map(({ lock, read, write }) => [lock >= 0, lock < read, read < write]),
    ).toEqual([
      [true, true, true],
      [true, true, true],
    ]);
  });

  it('lit l’aperçu d’un lien sans ouvrir de transaction', async () => {
    await groupWithLink();
    const readOnly = createDrizzleGroupStore(db, () =>
      Promise.reject(new Error('aucune transaction attendue pour une lecture')),
    );

    expect(await readOnly.previewInvitation(LINK_A, bob.id, atMinute(2))).toEqual({
      kind: 'invited',
      groupName: 'Famille Martin',
      memberCount: 1,
    });
  });
});
