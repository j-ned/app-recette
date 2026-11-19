import { asc, eq } from 'drizzle-orm';
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { createDrizzleCommentStore } from '../db/drizzle-comment-store.js';
import { createDrizzleFavoriteStore } from '../db/drizzle-favorite-store.js';
import { createDrizzleGroupStore } from '../db/drizzle-group-store.js';
import { createDrizzleMessageStore } from '../db/drizzle-message-store.js';
import { type AppDatabase, createDrizzleStore } from '../db/drizzle-store.js';
import { createDrizzleVoteStore } from '../db/drizzle-vote-store.js';
import { groupMembers, groups } from '../db/schema.js';
import type { Transact } from '../db/transactions.js';
import type { Clock } from '../rate-limit.js';
import { openAdminSession } from '../testing/admin.js';
import { pgliteHarness } from '../testing/auth-spec-harness.js';
import { aCreateGroupInput } from '../testing/group-builder.js';
import {
  createGroup,
  groupPath,
  groupsPath,
  invitationAcceptPath,
  issueLink,
  joinWith,
  jsonRequest,
  received,
} from '../testing/groups.js';
import { aTestUser, openSession, type TestSession } from '../testing/session.js';
import { buildTestApp, type TestApp } from '../testing/test-app.js';
import { eraseAccountData } from './account-erasure.js';

const NOW = Date.UTC(2026, 10, 19, 10, 0, 0);
const frozenClock: Clock = { now: () => NOW };

const ANA = aTestUser();
const BOB = aTestUser({
  name: 'Bob',
  email: 'bob@famille.example',
  password: 'cheval-batterie-agrafe',
});
const EVE = aTestUser({
  name: 'Ève',
  email: 'eve@famille.example',
  password: 'radis-velo-parapluie',
});

const ACCOUNT_CLOSING = {
  status: 409,
  mediaType: 'application/problem+json',
  body: {
    type: 'about:blank',
    title: 'Compte en cours de suppression',
    status: 409,
    code: 'ACCOUNT_CLOSING',
  },
};

interface RaceScene extends TestApp {
  readonly db: AppDatabase;
  /** `work` s'exécute une fois, quand les données du compte sont effacées et le compte pas encore. */
  readonly betweenErasureAndRemoval: (work: () => Promise<void>) => void;
  readonly dispose: () => Promise<void>;
}

async function raceScene(): Promise<RaceScene> {
  const harness = await pgliteHarness();
  assert(harness.database.kind === 'drizzle', 'base Drizzle attendue');
  const { db } = harness.database;
  const transact: Transact = (work) => db.transaction(work);
  const ports = {
    recipes: createDrizzleStore(db, transact),
    favorites: createDrizzleFavoriteStore(db),
    comments: createDrizzleCommentStore(db),
    votes: createDrizzleVoteStore(db),
    groups: createDrizzleGroupStore(db, transact),
    messages: createDrizzleMessageStore(db),
  };
  const erase = eraseAccountData({ ...ports, clock: frozenClock });
  let pending: (() => Promise<void>) | null = null;
  const testApp = buildTestApp(
    {
      store: ports.recipes,
      favorites: ports.favorites,
      comments: ports.comments,
      votes: ports.votes,
      groups: ports.groups,
      messages: ports.messages,
      clock: frozenClock,
    },
    {
      database: harness.database,
      eraseAccountData: async (userId) => {
        await erase(userId);
        const work = pending;
        pending = null;
        await work?.();
      },
    },
  );
  return {
    ...testApp,
    db,
    betweenErasureAndRemoval: (work) => {
      pending = work;
    },
    dispose: harness.dispose,
  };
}

async function brokenGroups(db: AppDatabase) {
  const all = await db.select({ id: groups.id, name: groups.name }).from(groups);
  const memberships = await db
    .select({ groupId: groupMembers.groupId, role: groupMembers.role })
    .from(groupMembers);
  const namesWhere = (missing: (groupId: string) => boolean) =>
    all
      .filter(({ id }) => missing(id))
      .map(({ name }) => name)
      .sort((a, b) => a.localeCompare(b));
  return {
    withoutOwner: namesWhere(
      (id) => !memberships.some((m) => m.groupId === id && m.role === 'owner'),
    ),
    withoutMember: namesWhere((id) => !memberships.some((m) => m.groupId === id)),
  };
}

const membersByArrival = (db: AppDatabase, groupId: string) =>
  db
    .select({ userId: groupMembers.userId, role: groupMembers.role })
    .from(groupMembers)
    .where(eq(groupMembers.groupId, groupId))
    .orderBy(asc(groupMembers.seq));

interface Deletion {
  readonly by: string;
  readonly status: number;
  readonly remove: (eve: TestSession, admin: TestSession) => Promise<Response>;
}

const deletions: readonly Deletion[] = [
  {
    by: 'demandée par la personne',
    status: 200,
    remove: (eve) =>
      eve.request('/api/auth/delete-user', jsonRequest('POST', { password: EVE.password })),
  },
  {
    by: 'faite par l’administration',
    status: 204,
    remove: (eve, admin) =>
      admin.request(`/api/admin/accounts/${encodeURIComponent(eve.userId)}`, {
        method: 'DELETE',
      }),
  },
];

describe.each(deletions)('Suppression d’un compte $by, requêtes concurrentes', (deletion) => {
  let scene: RaceScene;
  let ana: TestSession;
  let bob: TestSession;
  let eve: TestSession;
  let admin: TestSession;

  beforeEach(async () => {
    scene = await raceScene();
    ana = await openSession(scene, ANA);
    bob = await openSession(scene, BOB);
    eve = await openSession(scene, EVE);
    admin = await openAdminSession(scene);
  });

  afterEach(async () => {
    await scene.dispose();
  });

  it('une adhésion pendant la suppression d’un compte ne laisse aucun groupe sans propriétaire', async () => {
    const family = await createGroup(ana, aCreateGroupInput({ name: 'Famille Martin' }));
    const link = await issueLink(ana, family);
    const during: Record<string, unknown> = {};
    scene.betweenErasureAndRemoval(async () => {
      during['eveJoins'] = await received(
        await eve.request(invitationAcceptPath, jsonRequest('POST', { token: link })),
      );
      await joinWith(bob, link);
      during['anaLeaves'] = await received(
        await ana.request(`${groupPath(family)}/membership`, { method: 'DELETE' }),
      );
    });

    const res = await deletion.remove(eve, admin);

    expect(res.status).toBe(deletion.status);
    expect(await brokenGroups(scene.db)).toEqual({ withoutOwner: [], withoutMember: [] });
    expect(await membersByArrival(scene.db, family)).toEqual([
      { userId: bob.userId, role: 'owner' },
    ]);
    expect(during).toEqual({
      eveJoins: ACCOUNT_CLOSING,
      anaLeaves: { status: 200, mediaType: 'application/json', body: { outcome: 'left' } },
    });
  });

  it('une création de groupe pendant la suppression d’un compte ne laisse aucun groupe sans membre', async () => {
    const family = await createGroup(ana, aCreateGroupInput({ name: 'Famille Martin' }));
    const during: Record<string, unknown> = {};
    scene.betweenErasureAndRemoval(async () => {
      during['eveCreates'] = await received(
        await eve.request(
          groupsPath,
          jsonRequest('POST', aCreateGroupInput({ name: 'Carnet d’Ève' })),
        ),
      );
    });

    const res = await deletion.remove(eve, admin);

    expect(res.status).toBe(deletion.status);
    expect(await brokenGroups(scene.db)).toEqual({ withoutOwner: [], withoutMember: [] });
    expect((await scene.db.select({ id: groups.id }).from(groups)).map(({ id }) => id)).toEqual([
      family,
    ]);
    expect(during).toEqual({ eveCreates: ACCOUNT_CLOSING });
  });
});
