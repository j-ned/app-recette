import { inspect } from 'node:util';
import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { UserIdSchema } from '../auth/auth-service.js';
import { groupInvitations } from '../db/schema.js';
import { aCreateGroupInput } from '../testing/group-builder.js';
import {
  addMembers,
  createGroup,
  fingerprintOf,
  groupPath,
  groupScene,
  groupsPath,
  type GroupScene,
  invitationAcceptPath,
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

const DAY_MS = 86_400_000;
const NOW = Date.UTC(2026, 10, 14, 9, 30, 30);
const iso = (ms: number) => new Date(ms).toISOString();

const UNKNOWN_GROUP_ID = '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d';
const UNKNOWN_TOKEN = 'Q'.repeat(43);
const token: unknown = expect.stringMatching(/^[A-Za-z0-9_-]{43}$/);

const withIp = (init: RequestInit, ip: string): RequestInit => ({
  ...init,
  headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
});

const issue = (session: TestSession, groupId: string, body: unknown, ip = '203.0.113.7') =>
  session.request(invitationPath(groupId), withIp(jsonRequest('PUT', body), ip));

const revoke = (session: TestSession, groupId: string, ip = '203.0.113.7') =>
  session.request(invitationPath(groupId), withIp({ method: 'DELETE' }, ip));

const preview = (session: TestSession, body: unknown, ip = '203.0.113.7') =>
  session.request(invitationPreviewPath, withIp(jsonRequest('POST', body), ip));

const accept = (session: TestSession, body: unknown, ip = '203.0.113.7') =>
  session.request(invitationAcceptPath, withIp(jsonRequest('POST', body), ip));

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

const invitationOf = async (session: TestSession, groupId: string) =>
  z.object({ invitation: z.unknown() }).parse(await detailOf(session, groupId)).invitation;

describe('Groupes — inviter et rejoindre par lien', () => {
  let now: number;
  let scene: GroupScene;
  let ana: TestSession;
  let bob: TestSession;
  let dan: TestSession;

  beforeEach(async () => {
    now = NOW;
    scene = await groupScene({ now: () => now });
    ana = await openSession(scene);
    bob = await openSession(scene, aTestUser({ name: 'Bob', email: 'bob@famille.example' }));
    dan = await openSession(scene, aTestUser({ name: 'Dan', email: 'dan@famille.example' }));
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await scene.dispose();
  });

  describe('émettre et révoquer le lien', () => {
    it.each([1, 7, 30])(
      'crée un lien de %i jours et ne rend le jeton qu’une seule fois',
      async (durationDays) => {
        const groupId = await createGroup(ana);

        const res = await issue(ana, groupId, { durationDays });

        const expiresAt = iso(NOW + durationDays * DAY_MS);
        const issued = await received(res);
        expect(issued).toEqual({
          status: 200,
          mediaType: 'application/json',
          body: { token, expiresAt },
        });
        const detailText = await (await ana.request(groupPath(groupId))).text();
        expect(JSON.parse(detailText)).toMatchObject({
          viewerRole: 'owner',
          invitation: { expiresAt },
        });
        expect(detailText).not.toContain(z.object({ token: z.string() }).parse(issued.body).token);
      },
    );

    it('n’enregistre en base que l’empreinte SHA-256 du jeton', async () => {
      const groupId = await createGroup(ana);

      const issued = await issueLink(ana, groupId, 7);

      const rows = await scene.db.select().from(groupInvitations);
      expect(rows).toEqual([
        {
          groupId,
          tokenHash: fingerprintOf(issued),
          expiresAt: new Date(NOW + 7 * DAY_MS),
          createdAt: new Date(NOW),
        },
      ]);
      expect(inspect(rows)).not.toContain(issued);
    });

    it('remplace le lien actif : l’ancien jeton ne vaut plus rien, le nouveau ouvre le groupe', async () => {
      const groupId = await createGroup(ana);
      const first = await issueLink(ana, groupId, 7);

      const second = await issueLink(ana, groupId, 1);

      expect(await receivedProblem(await preview(dan, { token: first }))).toEqual(
        problemResponse(404, 'INVITATION_INVALID'),
      );
      expect(await received(await preview(dan, { token: second }))).toMatchObject({ status: 200 });
      expect(await invitationOf(ana, groupId)).toEqual({ expiresAt: iso(NOW + DAY_MS) });
    });

    it('révoque le lien (204), qui ne permet plus de rejoindre, et répond 204 s’il n’y en a plus', async () => {
      const groupId = await createGroup(ana);
      const issued = await issueLink(ana, groupId);

      const revoked = await revoke(ana, groupId);
      const revokedAgain = await revoke(ana, groupId);

      expect([revoked.status, revokedAgain.status]).toEqual([204, 204]);
      expect(await revoked.text()).toBe('');
      expect(await receivedProblem(await accept(bob, { token: issued }))).toEqual(
        problemResponse(404, 'INVITATION_INVALID'),
      );
      expect(await invitationOf(ana, groupId)).toBeNull();
    });

    it('ne montre plus au propriétaire un lien arrivé à expiration', async () => {
      const groupId = await createGroup(ana);
      await issueLink(ana, groupId, 1);

      now = NOW + DAY_MS - 1;
      const beforeExpiry = await invitationOf(ana, groupId);
      now = NOW + DAY_MS;
      const atExpiry = await invitationOf(ana, groupId);

      expect([beforeExpiry, atExpiry]).toEqual([{ expiresAt: iso(NOW + DAY_MS) }, null]);
    });

    it.each([
      {
        label: 'créer',
        send: (session: TestSession, id: string) => issue(session, id, { durationDays: 7 }),
      },
      { label: 'révoquer', send: (session: TestSession, id: string) => revoke(session, id) },
    ])(
      'refuse 403 à un membre et 404 à un étranger de $label un lien, sans toucher au lien',
      async ({ send }) => {
        const groupId = await createGroup(ana);
        const issued = await issueLink(ana, groupId);
        await joinWith(bob, issued);

        const byMember = await send(bob, groupId);
        const notFound = await Promise.all([
          send(dan, groupId),
          send(ana, UNKNOWN_GROUP_ID),
          send(ana, 'pas-un-uuid'),
        ]);

        expect(await receivedProblem(byMember)).toEqual(problemResponse(403, 'GROUP_OWNER_ONLY'));
        const bodies = await Promise.all(notFound.map((res) => res.text()));
        expect(notFound.map((res) => [res.status, mediaTypeOf(res)])).toEqual([
          [404, 'application/problem+json'],
          [404, 'application/problem+json'],
          [404, 'application/problem+json'],
        ]);
        expect(new Set(bodies).size).toBe(1);
        expect(bodies[0]).not.toContain('Famille Martin');
        expect(await received(await preview(dan, { token: issued }))).toMatchObject({
          status: 200,
          body: { status: 'invited', memberCount: 2 },
        });
      },
    );

    it.each([
      { label: 'une durée hors des choix', body: { durationDays: 2 } },
      { label: 'une durée nulle', body: { durationDays: 0 } },
      { label: 'une durée en texte', body: { durationDays: '7' } },
      { label: 'sans durée', body: {} },
    ])('refuse 400 $label, sans créer de lien', async ({ body }) => {
      const groupId = await createGroup(ana);

      const res = await issue(ana, groupId, body);

      expect(await receivedProblem(res)).toEqual(problemResponse(400));
      expect(await invitationOf(ana, groupId)).toBeNull();
    });
  });

  describe('aperçu et adhésion', () => {
    it('montre le nom et le nombre de membres à une personne connectée qui a le lien, sans la faire entrer', async () => {
      const groupId = await createGroup(ana, aCreateGroupInput({ name: 'Famille Martin' }));
      const issued = await issueLink(ana, groupId);

      const res = await preview(dan, { token: issued });

      expect(await received(res)).toEqual({
        status: 200,
        mediaType: 'application/json',
        body: { status: 'invited', groupName: 'Famille Martin', memberCount: 1 },
      });
      expect(await listOf(dan)).toEqual([]);
    });

    it('signale à un membre qu’il fait déjà partie du groupe, avec son identifiant', async () => {
      const groupId = await createGroup(ana, aCreateGroupInput({ name: 'Famille Martin' }));
      const issued = await issueLink(ana, groupId);

      const res = await preview(ana, { token: issued });

      expect(await received(res)).toEqual({
        status: 200,
        mediaType: 'application/json',
        body: { status: 'member', groupId, groupName: 'Famille Martin' },
      });
    });

    it('répond la même 404 INVITATION_INVALID pour un lien inconnu, expiré ou révoqué', async () => {
      const expiringGroup = await createGroup(ana, aCreateGroupInput({ name: 'Famille Martin' }));
      const revokedGroup = await createGroup(ana, aCreateGroupInput({ name: 'Amis du jeudi' }));
      const expired = await issueLink(ana, expiringGroup, 1);
      const revoked = await issueLink(ana, revokedGroup, 30);
      expect((await revoke(ana, revokedGroup)).status).toBe(204);
      now = NOW + DAY_MS;

      const responses = [];
      for (const candidate of [UNKNOWN_TOKEN, expired, revoked]) {
        responses.push(await preview(dan, { token: candidate }));
        responses.push(await accept(dan, { token: candidate }));
      }

      const bodies = await Promise.all(responses.map((res) => res.text()));
      expect(responses.map((res) => [res.status, mediaTypeOf(res)])).toEqual(
        Array.from({ length: 6 }, () => [404, 'application/problem+json']),
      );
      expect(new Set(bodies).size).toBe(1);
      expect(JSON.parse(bodies[0] ?? '{}')).toMatchObject({ code: 'INVITATION_INVALID' });
      expect(bodies[0]).not.toContain('Famille Martin');
      expect(bodies[0]).not.toContain('Amis du jeudi');
      expect(await listOf(dan)).toEqual([]);
    });

    it('fait rejoindre le groupe (200 groupId), puis le membre le voit dans sa liste', async () => {
      const groupId = await createGroup(ana, aCreateGroupInput({ name: 'Famille Martin' }));
      const issued = await issueLink(ana, groupId);

      const res = await accept(bob, { token: issued });

      expect(await received(res)).toEqual({
        status: 200,
        mediaType: 'application/json',
        body: { groupId },
      });
      expect(await listOf(bob)).toEqual([
        { id: groupId, name: 'Famille Martin', memberCount: 2, role: 'member' },
      ]);
      expect(await listOf(ana)).toEqual([
        { id: groupId, name: 'Famille Martin', memberCount: 2, role: 'owner' },
      ]);
    });

    it('montre aux membres la liste par ordre d’arrivée, sans aucune information de lien', async () => {
      const groupId = await createGroup(ana, aCreateGroupInput({ description: null }));
      const issued = await issueLink(ana, groupId);
      const cleo = await openSession(
        scene,
        aTestUser({ name: 'Cléo', email: 'cleo@famille.example' }),
      );
      now = NOW + 60_000;
      await joinWith(cleo, issued);
      now = NOW + 120_000;
      await joinWith(bob, issued);

      const detail = await detailOf(bob, groupId);

      expect(detail).toEqual({
        viewerRole: 'member',
        id: groupId,
        name: 'Famille Martin',
        description: null,
        members: [
          { id: ana.userId, name: 'Ana', role: 'owner', joinedAt: iso(NOW), isViewer: false },
          {
            id: cleo.userId,
            name: 'Cléo',
            role: 'member',
            joinedAt: iso(NOW + 60_000),
            isViewer: false,
          },
          {
            id: bob.userId,
            name: 'Bob',
            role: 'member',
            joinedAt: iso(NOW + 120_000),
            isViewer: true,
          },
        ],
      });
      expect(detail).not.toHaveProperty('invitation');
    });

    it('rejoindre à nouveau rend le même groupe sans créer de doublon', async () => {
      const groupId = await createGroup(ana);
      const issued = await issueLink(ana, groupId);
      await joinWith(bob, issued);

      const bobAgain = await accept(bob, { token: issued });
      const owner = await accept(ana, { token: issued });

      expect([(await received(bobAgain)).body, (await received(owner)).body]).toEqual([
        { groupId },
        { groupId },
      ]);
      expect([bobAgain.status, owner.status]).toEqual([200, 200]);
      expect(await listOf(ana)).toEqual([
        { id: groupId, name: 'Famille Martin', memberCount: 2, role: 'owner' },
      ]);
    });

    it('refuse 409 GROUP_FULL à qui veut entrer dans un groupe de 30 membres', async () => {
      const groupId = await createGroup(ana);
      const issued = await issueLink(ana, groupId);
      await addMembers(scene, issued, 29, new Date(NOW));

      const res = await accept(dan, { token: issued });

      expect(await receivedProblem(res)).toEqual(problemResponse(409, 'GROUP_FULL'));
      expect(await listOf(dan)).toEqual([]);
    });

    it('refuse 409 GROUP_QUOTA_REACHED à une personne qui a déjà 10 groupes', async () => {
      for (let index = 0; index < 10; index++) {
        const outcome = await scene.groups.create(
          { id: UserIdSchema.parse(dan.userId), name: 'Dan' },
          aCreateGroupInput({ name: `Groupe ${String(index + 1)}` }),
          new Date(NOW),
        );
        assert(outcome.kind === 'created', `création préalable refusée (${outcome.kind})`);
      }
      const groupId = await createGroup(ana);
      const issued = await issueLink(ana, groupId);

      const res = await accept(dan, { token: issued });

      expect(await receivedProblem(res)).toEqual(problemResponse(409, 'GROUP_QUOTA_REACHED'));
      expect(await listOf(ana)).toEqual([
        { id: groupId, name: 'Famille Martin', memberCount: 1, role: 'owner' },
      ]);
    });

    it('refuse 409 ACCOUNT_CLOSING l’adhésion d’un compte dont la suppression est en cours, sans rien révéler du groupe', async () => {
      const groupId = await createGroup(ana);
      const issued = await issueLink(ana, groupId);
      await scene.groups.leaveAll(UserIdSchema.parse(dan.userId), new Date(now));
      now += 10 * 60_000 - 1;

      const res = await accept(dan, { token: issued });

      expect(await received(res)).toEqual({
        status: 409,
        mediaType: 'application/problem+json',
        body: {
          type: 'about:blank',
          title: 'Compte en cours de suppression',
          status: 409,
          code: 'ACCOUNT_CLOSING',
        },
      });
      expect(await listOf(dan)).toEqual([]);
      expect(await listOf(ana)).toEqual([
        { id: groupId, name: 'Famille Martin', memberCount: 1, role: 'owner' },
      ]);
    });

    it('fait adhérer de nouveau dix minutes après le début d’une suppression interrompue', async () => {
      const groupId = await createGroup(ana);
      const issued = await issueLink(ana, groupId);
      await scene.groups.leaveAll(UserIdSchema.parse(dan.userId), new Date(now));
      now += 10 * 60_000;

      const res = await accept(dan, { token: issued });

      expect(await received(res)).toEqual({
        status: 200,
        mediaType: 'application/json',
        body: { groupId },
      });
    });
  });

  describe('accès et validation', () => {
    it.each([
      {
        label: 'la création du lien',
        method: 'PUT',
        path: invitationPath,
        body: (): unknown => ({ durationDays: 7 }),
      },
      { label: 'la révocation', method: 'DELETE', path: invitationPath, body: () => undefined },
      {
        label: 'l’aperçu',
        method: 'POST',
        path: () => invitationPreviewPath,
        body: (issued: string): unknown => ({ token: issued }),
      },
      {
        label: 'l’adhésion',
        method: 'POST',
        path: () => invitationAcceptPath,
        body: (issued: string): unknown => ({ token: issued }),
      },
    ])('refuse 401 sans session : $label, sans rien changer', async ({ method, path, body }) => {
      const groupId = await createGroup(ana);
      const issued = await issueLink(ana, groupId);
      const payload = body(issued);

      const res = await scene.app.request(
        path(groupId),
        browserRequest(payload === undefined ? { method } : jsonRequest(method, payload)),
      );

      expect(await receivedProblem(res)).toEqual(problemResponse(401));
      expect(await invitationOf(ana, groupId)).toEqual({ expiresAt: iso(NOW + 7 * DAY_MS) });
      expect(await received(await preview(dan, { token: issued }))).toMatchObject({
        status: 200,
        body: { status: 'invited', memberCount: 1 },
      });
    });

    it.each([
      { route: 'l’aperçu', kind: '42 caractères', send: preview, body: { token: 'Q'.repeat(42) } },
      { route: 'l’aperçu', kind: '44 caractères', send: preview, body: { token: 'Q'.repeat(44) } },
      {
        route: 'l’aperçu',
        kind: 'caractère hors base64url',
        send: preview,
        body: { token: `${'Q'.repeat(42)}+` },
      },
      { route: 'l’aperçu', kind: 'absent', send: preview, body: {} },
      { route: 'l’adhésion', kind: '42 caractères', send: accept, body: { token: 'Q'.repeat(42) } },
      {
        route: 'l’adhésion',
        kind: 'avec remplissage',
        send: accept,
        body: { token: `${'Q'.repeat(42)}=` },
      },
      { route: 'l’adhésion', kind: 'numérique', send: accept, body: { token: 42 } },
      { route: 'l’adhésion', kind: 'absent', send: accept, body: {} },
    ])('refuse 400 un jeton mal formé à $route : $kind', async ({ send, body }) => {
      const res = await send(dan, body);

      expect(await receivedProblem(res)).toEqual(problemResponse(400));
      expect(await listOf(dan)).toEqual([]);
    });

    it('n’accepte le jeton que dans le corps, jamais dans l’adresse', async () => {
      const groupId = await createGroup(ana);
      const issued = await issueLink(ana, groupId);

      const inQuery = await dan.request(
        `${invitationAcceptPath}?token=${issued}`,
        jsonRequest('POST', {}),
      );
      const inPath = await dan.request(`/api/invitations/${issued}`);

      expect([inQuery.status, inPath.status]).toEqual([400, 404]);
      expect(await listOf(dan)).toEqual([]);
    });

    it('ne laisse en cache ni le jeton émis ni l’aperçu', async () => {
      const groupId = await createGroup(ana);
      const issuedRes = await issue(ana, groupId, { durationDays: 7 });
      assert(issuedRes.status === 200, `émission de lien refusée (${String(issuedRes.status)})`);
      const { token: issued } = z.object({ token: z.string() }).parse(await issuedRes.json());

      const previewRes = await preview(dan, { token: issued });

      expect([issuedRes.status, previewRes.status]).toEqual([200, 200]);
      expect([
        issuedRes.headers.get('cache-control'),
        previewRes.headers.get('cache-control'),
      ]).toEqual(['no-store', 'no-store']);
    });
  });

  describe('débit', () => {
    interface Attempt {
      readonly groupId: string;
      readonly token: string;
      readonly index: number;
      readonly ip: string;
    }

    it.each([
      {
        budget: 'group-invite',
        expected: [200, 204, 200, 204, 200, 204, 200, 204, 200, 204],
        send: ({ groupId, index, ip }: Attempt) =>
          index % 2 === 0 ? issue(ana, groupId, { durationDays: 7 }, ip) : revoke(ana, groupId, ip),
      },
      {
        budget: 'group-join',
        expected: Array<number>(10).fill(200),
        send: ({ token: issued, index, ip }: Attempt) =>
          index % 2 === 0
            ? preview(bob, { token: issued }, ip)
            : accept(bob, { token: issued }, ip),
      },
    ])(
      'limite $budget à 10 requêtes par minute et par IP (429), budget commun à ses deux routes',
      async ({ expected, send }) => {
        const groupId = await createGroup(ana);
        const issued = await issueLink(ana, groupId);
        const attempt = (index: number, ip: string) => send({ groupId, token: issued, index, ip });

        const statuses = [];
        for (let index = 0; index < 10; index++) {
          statuses.push((await attempt(index, '192.0.2.44')).status);
        }
        const blocked = await attempt(10, '192.0.2.44');
        const otherIp = await attempt(10, '198.51.100.9');

        expect(statuses).toEqual(expected);
        expect(blocked.headers.get('retry-after')).toBe('30');
        expect(await receivedProblem(blocked)).toEqual(problemResponse(429));
        expect(otherIp.status).toBe(200);
      },
    );
  });

  describe('journaux', () => {
    it('n’écrit le jeton dans aucun journal, ni à l’émission, ni à l’aperçu, ni à l’adhésion', async () => {
      const lines: string[] = [];
      const record = (...args: unknown[]) => {
        lines.push(args.map((arg) => (typeof arg === 'string' ? arg : inspect(arg))).join(' '));
      };
      for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
        vi.spyOn(console, level).mockImplementation(record);
      }
      const groupId = await createGroup(ana);
      const issued = await issueLink(ana, groupId);

      await preview(dan, { token: issued });
      await joinWith(bob, issued);
      expect((await revoke(ana, groupId)).status).toBe(204);
      await accept(dan, { token: issued });

      expect(lines.some((line) => line.includes(invitationAcceptPath))).toBe(true);
      expect(lines.filter((line) => line.includes(issued))).toEqual([]);
    });
  });
});
