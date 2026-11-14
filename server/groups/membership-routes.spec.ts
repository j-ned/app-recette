import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { groupInvitations, groupMembers, groups } from '../db/schema.js';
import { aCreateGroupInput } from '../testing/group-builder.js';
import {
  createGroup,
  groupPath,
  groupScene,
  groupsPath,
  type GroupScene,
  invitationPath,
  invitationPreviewPath,
  issueLink,
  joinWith,
  jsonRequest,
  mediaTypeOf,
  problemResponse,
  received,
  receivedProblem,
} from '../testing/groups.js';
import { aTestUser, browserRequest, openSession, type TestSession } from '../testing/session.js';

const NOW = Date.UTC(2026, 10, 14, 9, 30, 30);
const iso = (ms: number) => new Date(ms).toISOString();

const UNKNOWN_GROUP_ID = '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d';

const membershipPath = (groupId: string) => `${groupPath(groupId)}/membership`;

const memberPath = (groupId: string, memberId: string) =>
  `${groupPath(groupId)}/members/${encodeURIComponent(memberId)}`;

const leave = (session: TestSession, groupId: string, ip = '203.0.113.7') =>
  session.request(membershipPath(groupId), {
    method: 'DELETE',
    headers: { 'x-forwarded-for': ip },
  });

const removeMember = (
  session: TestSession,
  groupId: string,
  memberId: string,
  ip = '203.0.113.7',
) =>
  session.request(memberPath(groupId, memberId), {
    method: 'DELETE',
    headers: { 'x-forwarded-for': ip },
  });

async function listOf(session: TestSession): Promise<unknown> {
  const res = await session.request(groupsPath);
  expect(res.status).toBe(200);
  return res.json();
}

async function detailOf(session: TestSession, groupId: string): Promise<unknown> {
  const res = await session.request(groupPath(groupId));
  expect(res.status).toBe(200);
  return res.json();
}

const MembersSchema = z.object({
  members: z.array(z.object({ name: z.string(), role: z.string() })),
});

const memberNamesOf = async (session: TestSession, groupId: string) =>
  MembersSchema.parse(await detailOf(session, groupId)).members.map(({ name, role }) => [
    name,
    role,
  ]);

const expectIdentical404 = async (responses: readonly Response[]) => {
  const bodies = await Promise.all(responses.map((res) => res.text()));
  expect(responses.map((res) => [res.status, mediaTypeOf(res)])).toEqual(
    responses.map(() => [404, 'application/problem+json']),
  );
  expect(new Set(bodies).size).toBe(1);
  expect(bodies[0]).not.toContain('Famille Martin');
};

describe('Groupes — quitter, retirer, transmettre la propriété', () => {
  let scene: GroupScene;
  let ana: TestSession;
  let bob: TestSession;
  let cleo: TestSession;
  let dan: TestSession;
  let now: number;

  /** Ana fonde le groupe, Bob arrive une minute plus tard, Cléo deux minutes plus tard. */
  const family = async () => {
    const groupId = await createGroup(ana, aCreateGroupInput({ name: 'Famille Martin' }));
    const token = await issueLink(ana, groupId);
    now = NOW + 60_000;
    await joinWith(bob, token);
    now = NOW + 120_000;
    await joinWith(cleo, token);
    return { groupId, token };
  };

  beforeEach(async () => {
    now = NOW;
    scene = await groupScene({ now: () => now });
    ana = await openSession(scene);
    bob = await openSession(scene, aTestUser({ name: 'Bob', email: 'bob@famille.example' }));
    cleo = await openSession(scene, aTestUser({ name: 'Cléo', email: 'cleo@famille.example' }));
    dan = await openSession(scene, aTestUser({ name: 'Dan', email: 'dan@famille.example' }));
  });

  afterEach(async () => {
    await scene.dispose();
  });

  describe('quitter', () => {
    it('quitter rend left, puis le groupe répond 404 à l’ancien membre', async () => {
      const { groupId } = await family();

      const res = await leave(bob, groupId);

      expect(await received(res)).toEqual({
        status: 200,
        mediaType: 'application/json',
        body: { outcome: 'left' },
      });
      expect(await receivedProblem(await bob.request(groupPath(groupId)))).toEqual(
        problemResponse(404),
      );
      expect(await listOf(bob)).toEqual([]);
      expect(await memberNamesOf(ana, groupId)).toEqual([
        ['Ana', 'owner'],
        ['Cléo', 'member'],
      ]);
    });

    it('quitter en dernier rend group-deleted, puis le groupe n’existe plus pour personne', async () => {
      const groupId = await createGroup(ana, aCreateGroupInput({ name: 'Famille Martin' }));
      const token = await issueLink(ana, groupId);

      const res = await leave(ana, groupId);

      expect(await received(res)).toEqual({
        status: 200,
        mediaType: 'application/json',
        body: { outcome: 'group-deleted' },
      });
      expect(await receivedProblem(await ana.request(groupPath(groupId)))).toEqual(
        problemResponse(404),
      );
      expect(await listOf(ana)).toEqual([]);
      expect(
        await receivedProblem(
          await dan.request(invitationPreviewPath, jsonRequest('POST', { token })),
        ),
      ).toEqual(problemResponse(404, 'INVITATION_INVALID'));
      expect([
        await scene.db.$count(groups),
        await scene.db.$count(groupMembers),
        await scene.db.$count(groupInvitations),
      ]).toEqual([0, 0, 0]);
    });

    it('après le départ d’Ana, Bob est propriétaire, le lien d’Ana ne vaut plus rien, et Bob peut inviter', async () => {
      const { groupId, token } = await family();

      const res = await leave(ana, groupId);

      expect(await received(res)).toEqual({
        status: 200,
        mediaType: 'application/json',
        body: { outcome: 'left' },
      });
      expect(await detailOf(bob, groupId)).toEqual({
        viewerRole: 'owner',
        id: groupId,
        name: 'Famille Martin',
        description: 'Les recettes du dimanche',
        members: [
          {
            id: bob.userId,
            name: 'Bob',
            role: 'owner',
            joinedAt: iso(NOW + 60_000),
            isViewer: true,
          },
          {
            id: cleo.userId,
            name: 'Cléo',
            role: 'member',
            joinedAt: iso(NOW + 120_000),
            isViewer: false,
          },
        ],
        invitation: null,
      });
      expect(await receivedProblem(await ana.request(groupPath(groupId)))).toEqual(
        problemResponse(404),
      );
      expect(
        await receivedProblem(
          await dan.request(invitationPreviewPath, jsonRequest('POST', { token })),
        ),
      ).toEqual(problemResponse(404, 'INVITATION_INVALID'));
      const issued = await bob.request(
        invitationPath(groupId),
        jsonRequest('PUT', { durationDays: 7 }),
      );
      expect(issued.status).toBe(200);
    });

    it('répond la même 404 à un étranger, pour un groupe inconnu et un identifiant non UUID, alors qu’un membre peut partir', async () => {
      const { groupId } = await family();

      const refused = [
        await leave(dan, groupId),
        await leave(ana, UNKNOWN_GROUP_ID),
        await leave(ana, 'pas-un-uuid'),
      ];
      const accepted = await leave(cleo, groupId);

      await expectIdentical404(refused);
      expect(accepted.status).toBe(200);
      expect(await memberNamesOf(ana, groupId)).toEqual([
        ['Ana', 'owner'],
        ['Bob', 'member'],
      ]);
    });
  });

  describe('retirer un membre', () => {
    it('la propriétaire retire un membre (204), qui perd l’accès au groupe', async () => {
      const { groupId } = await family();

      const res = await removeMember(ana, groupId, bob.userId);

      expect(res.status).toBe(204);
      expect(await res.text()).toBe('');
      expect(await receivedProblem(await bob.request(groupPath(groupId)))).toEqual(
        problemResponse(404),
      );
      expect(await listOf(bob)).toEqual([]);
      expect(await memberNamesOf(ana, groupId)).toEqual([
        ['Ana', 'owner'],
        ['Cléo', 'member'],
      ]);
    });

    it.each([
      { label: 'un autre membre', target: () => cleo },
      { label: 'la propriétaire', target: () => ana },
      { label: 'lui-même', target: () => bob },
    ])('refuse 403 GROUP_OWNER_ONLY à un membre qui retire $label', async ({ target }) => {
      const { groupId } = await family();

      const res = await removeMember(bob, groupId, target().userId);

      expect(await receivedProblem(res)).toEqual(problemResponse(403, 'GROUP_OWNER_ONLY'));
      expect(await memberNamesOf(ana, groupId)).toEqual([
        ['Ana', 'owner'],
        ['Bob', 'member'],
        ['Cléo', 'member'],
      ]);
    });

    it('répond la même 404 à un étranger, pour une cible hors du groupe ou inconnue, et pour un groupe inconnu, alors que la propriétaire peut retirer', async () => {
      const { groupId } = await family();

      const refused = [
        await removeMember(dan, groupId, bob.userId),
        await removeMember(ana, groupId, dan.userId),
        await removeMember(ana, groupId, 'personne-inconnue'),
        await removeMember(ana, UNKNOWN_GROUP_ID, bob.userId),
        await removeMember(ana, 'pas-un-uuid', bob.userId),
      ];
      const accepted = await removeMember(ana, groupId, cleo.userId);

      await expectIdentical404(refused);
      expect(accepted.status).toBe(204);
      expect(await memberNamesOf(ana, groupId)).toEqual([
        ['Ana', 'owner'],
        ['Bob', 'member'],
      ]);
    });

    it('refuse 409 OWNER_NOT_REMOVABLE à la propriétaire qui se retire elle-même', async () => {
      const { groupId } = await family();

      const res = await removeMember(ana, groupId, ana.userId);

      expect(await receivedProblem(res)).toEqual(problemResponse(409, 'OWNER_NOT_REMOVABLE'));
      expect(await memberNamesOf(bob, groupId)).toEqual([
        ['Ana', 'owner'],
        ['Bob', 'member'],
        ['Cléo', 'member'],
      ]);
    });
  });

  describe('accès et débit', () => {
    it.each([
      { label: 'quitter', path: (groupId: string) => membershipPath(groupId) },
      {
        label: 'retirer un membre',
        path: (groupId: string) => memberPath(groupId, bob.userId),
      },
    ])('refuse 401 sans session : $label, sans rien changer', async ({ path }) => {
      const { groupId } = await family();

      const res = await scene.app.request(path(groupId), browserRequest({ method: 'DELETE' }));

      expect(await receivedProblem(res)).toEqual(problemResponse(401));
      expect(await memberNamesOf(ana, groupId)).toEqual([
        ['Ana', 'owner'],
        ['Bob', 'member'],
        ['Cléo', 'member'],
      ]);
    });

    it('limite départs et retraits au budget d’écriture : 429 à la 61ᵉ requête de la minute pour une IP', async () => {
      const statuses = [];
      for (let index = 0; index < 60; index++) {
        const res =
          index % 2 === 0
            ? await leave(dan, UNKNOWN_GROUP_ID, '192.0.2.44')
            : await removeMember(dan, UNKNOWN_GROUP_ID, ana.userId, '192.0.2.44');
        statuses.push(res.status);
      }
      const blocked = await leave(dan, UNKNOWN_GROUP_ID, '192.0.2.44');
      const otherIp = await removeMember(dan, UNKNOWN_GROUP_ID, ana.userId, '198.51.100.9');

      expect(statuses).toEqual(Array<number>(60).fill(404));
      expect(blocked.headers.get('retry-after')).toBe('30');
      expect(await receivedProblem(blocked)).toEqual(problemResponse(429));
      expect(otherIp.status).toBe(404);
    });
  });
});
