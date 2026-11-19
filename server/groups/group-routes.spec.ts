import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { UserIdSchema } from '../auth/auth-service.js';
import { groupInvitations, groupMembers, groups } from '../db/schema.js';
import { aCreateGroupInput } from '../testing/group-builder.js';
import {
  createGroup,
  groupPath,
  groupScene,
  groupsPath,
  type GroupScene,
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
import type { GroupMemberIdentity } from './group-store.js';

const NOW = Date.UTC(2026, 10, 14, 9, 30, 30);
const NOW_ISO = '2026-11-14T09:30:30.000Z';
const fixedClock = { now: () => NOW };

const UNKNOWN_GROUP_ID = '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d';
const uuid: unknown = expect.stringMatching(
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
);

const identityOf = (session: TestSession, name: string): GroupMemberIdentity => ({
  id: UserIdSchema.parse(session.userId),
  name,
});

const create = (session: TestSession, body: unknown, ip?: string) =>
  session.request(groupsPath, {
    ...jsonRequest('POST', body),
    headers: {
      'content-type': 'application/json',
      ...(ip === undefined ? {} : { 'x-forwarded-for': ip }),
    },
  });

async function listOf(session: TestSession): Promise<unknown> {
  const res = await session.request(groupsPath);
  expect(res.status).toBe(200);
  return res.json();
}

describe('Groupes — créer, lister, consulter', () => {
  let scene: GroupScene;
  let ana: TestSession;
  let dan: TestSession;

  beforeEach(async () => {
    scene = await groupScene(fixedClock);
    ana = await openSession(scene);
    dan = await openSession(scene, aTestUser({ name: 'Dan', email: 'dan@famille.example' }));
  });

  afterEach(async () => {
    await scene.dispose();
  });

  it('crée un groupe et le rend à sa propriétaire (201), puis le liste dans ses groupes', async () => {
    const res = await create(
      ana,
      aCreateGroupInput({ name: 'Famille Martin', description: 'Les recettes du dimanche' }),
    );

    const created = await received(res);
    expect(created).toEqual({
      status: 201,
      mediaType: 'application/json',
      body: {
        viewerRole: 'owner',
        id: uuid,
        name: 'Famille Martin',
        description: 'Les recettes du dimanche',
        members: [
          { id: ana.userId, name: 'Ana', role: 'owner', joinedAt: NOW_ISO, isViewer: true },
        ],
        invitation: null,
      },
    });
    const { id } = z.object({ id: z.string() }).parse(created.body);
    expect(await listOf(ana)).toEqual([
      { id, name: 'Famille Martin', memberCount: 1, role: 'owner' },
    ]);
  });

  it('enregistre le nom rogné et une description vide comme absente', async () => {
    const res = await create(ana, { name: '  Famille Martin  ', description: '' });

    expect(await received(res)).toMatchObject({
      status: 201,
      body: { name: 'Famille Martin', description: null },
    });
  });

  it('fait propriétaire la personne connectée, quel que soit l’identifiant glissé dans le corps', async () => {
    const res = await create(ana, { ...aCreateGroupInput(), ownerId: dan.userId });

    expect(res.status).toBe(201);
    expect(await listOf(dan)).toEqual([]);
    expect(await listOf(ana)).toEqual([
      { id: expect.any(String) as unknown, name: 'Famille Martin', memberCount: 1, role: 'owner' },
    ]);
  });

  it('rend le détail du groupe à sa propriétaire', async () => {
    const id = await createGroup(ana, aCreateGroupInput({ description: null }));

    const res = await ana.request(groupPath(id));

    expect(await received(res)).toEqual({
      status: 200,
      mediaType: 'application/json',
      body: {
        viewerRole: 'owner',
        id,
        name: 'Famille Martin',
        description: null,
        members: [
          { id: ana.userId, name: 'Ana', role: 'owner', joinedAt: NOW_ISO, isViewer: true },
        ],
        invitation: null,
      },
    });
  });

  it('refuse 409 GROUP_QUOTA_REACHED au-delà de 10 groupes, sans rien créer', async () => {
    for (let index = 0; index < 10; index++) {
      const outcome = await scene.groups.create(
        identityOf(ana, 'Ana'),
        aCreateGroupInput({ name: `Groupe ${String(index + 1)}` }),
        new Date(NOW),
      );
      assert(outcome.kind === 'created', `création préalable refusée (${outcome.kind})`);
    }

    const res = await create(ana, aCreateGroupInput({ name: 'Onzième' }));

    expect(await receivedProblem(res)).toEqual(problemResponse(409, 'GROUP_QUOTA_REACHED'));
    const names = z.array(z.object({ name: z.string() })).parse(await listOf(ana));
    expect(names).toHaveLength(10);
    expect(names.map((group) => group.name)).not.toContain('Onzième');
  });

  it('refuse 409 ACCOUNT_CLOSING la création d’un compte dont la suppression est en cours, sans rien créer ni rien révéler', async () => {
    await scene.groups.leaveAll(identityOf(ana, 'Ana').id, new Date(NOW - 60_000));

    const res = await create(ana, aCreateGroupInput({ name: 'Pendant la suppression' }));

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
    expect(await listOf(ana)).toEqual([]);
  });

  it('crée de nouveau dix minutes après le début d’une suppression interrompue', async () => {
    await scene.groups.leaveAll(identityOf(ana, 'Ana').id, new Date(NOW - 10 * 60_000));

    const res = await create(ana, aCreateGroupInput({ name: 'Après la suppression avortée' }));

    expect(res.status).toBe(201);
    expect(await listOf(ana)).toEqual([
      { id: uuid, name: 'Après la suppression avortée', memberCount: 1, role: 'owner' },
    ]);
  });

  it.each([
    { label: 'un nom vide', body: { name: '', description: null } },
    { label: 'un nom fait d’espaces', body: { name: '   ', description: null } },
    { label: 'un nom de 61 caractères', body: { name: 'é'.repeat(61), description: null } },
    { label: 'un nom sur deux lignes', body: { name: 'Famille\nMartin', description: null } },
    { label: 'sans nom', body: { description: null } },
    {
      label: 'une description de 281 caractères',
      body: { name: 'Famille Martin', description: 'é'.repeat(281) },
    },
    {
      label: 'une description sur deux lignes',
      body: { name: 'Famille Martin', description: 'Ligne une\nLigne deux' },
    },
  ])('refuse 400 $label, sans rien créer', async ({ body }) => {
    const res = await create(ana, body);

    expect(await receivedProblem(res)).toEqual(problemResponse(400));
    expect(await listOf(ana)).toEqual([]);
  });

  it('répond 404 identique à un étranger, pour un groupe inconnu et pour un identifiant non UUID', async () => {
    const id = await createGroup(ana);

    const responses = await Promise.all(
      [id, UNKNOWN_GROUP_ID, 'pas-un-uuid'].map((groupId) => dan.request(groupPath(groupId))),
    );

    const bodies = await Promise.all(responses.map((res) => res.text()));
    expect(responses.map((res) => [res.status, mediaTypeOf(res)])).toEqual([
      [404, 'application/problem+json'],
      [404, 'application/problem+json'],
      [404, 'application/problem+json'],
    ]);
    expect(new Set(bodies).size).toBe(1);
    expect(bodies[0]).not.toContain('Famille Martin');
  });

  it('ne laisse aucune lecture en cache', async () => {
    const id = await createGroup(ana);

    const list = await ana.request(groupsPath);
    const detail = await ana.request(groupPath(id));

    expect([list.status, detail.status]).toEqual([200, 200]);
    expect([list.headers.get('cache-control'), detail.headers.get('cache-control')]).toEqual([
      'no-store',
      'no-store',
    ]);
  });

  it.each([
    { label: 'la liste', method: 'GET', path: () => groupsPath, body: undefined },
    { label: 'la création', method: 'POST', path: () => groupsPath, body: aCreateGroupInput() },
    { label: 'le détail', method: 'GET', path: (id: string) => groupPath(id), body: undefined },
  ])('refuse 401 sans session : $label', async ({ method, path, body }) => {
    const id = await createGroup(ana);

    const res = await scene.app.request(
      path(id),
      browserRequest(body === undefined ? { method } : jsonRequest(method, body)),
    );

    expect(await receivedProblem(res)).toEqual(problemResponse(401));
    expect(await listOf(ana)).toHaveLength(1);
  });

  it('limite les créations à 5 par minute et par IP (429)', async () => {
    const statuses = [];
    for (let index = 0; index < 5; index++) {
      statuses.push((await create(ana, aCreateGroupInput(), '203.0.113.7')).status);
    }
    const blocked = await create(ana, aCreateGroupInput(), '203.0.113.7');
    const otherIp = await create(ana, aCreateGroupInput(), '198.51.100.9');

    expect(statuses).toEqual(Array<number>(5).fill(201));
    expect(blocked.headers.get('retry-after')).toBe('30');
    expect(await receivedProblem(blocked)).toEqual(problemResponse(429));
    expect(otherIp.status).toBe(201);
    expect(await listOf(ana)).toHaveLength(6);
  });
});

describe('Groupes — modifier et supprimer', () => {
  let scene: GroupScene;
  let ana: TestSession;
  let bob: TestSession;
  let cleo: TestSession;
  let dan: TestSession;
  let now: number;

  const iso = (ms: number) => new Date(ms).toISOString();

  const retryAfterAt = (instant: number) => String((60_000 - (instant % 60_000)) / 1_000);

  const patchGroup = (session: TestSession, groupId: string, body: unknown, ip = '203.0.113.7') =>
    session.request(groupPath(groupId), {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
      body: JSON.stringify(body),
    });

  const deleteGroup = (session: TestSession, groupId: string, ip = '203.0.113.7') =>
    session.request(groupPath(groupId), { method: 'DELETE', headers: { 'x-forwarded-for': ip } });

  /** Ana fonde le groupe et émet un lien de 7 jours, Bob arrive une minute plus tard, Cléo deux minutes plus tard. */
  const family = async () => {
    const groupId = await createGroup(ana, aCreateGroupInput({ name: 'Famille Martin' }));
    const token = await issueLink(ana, groupId);
    now = NOW + 60_000;
    await joinWith(bob, token);
    now = NOW + 120_000;
    await joinWith(cleo, token);
    return { groupId, token };
  };

  const familyMembers = () => [
    { id: ana.userId, name: 'Ana', role: 'owner', joinedAt: iso(NOW), isViewer: true },
    { id: bob.userId, name: 'Bob', role: 'member', joinedAt: iso(NOW + 60_000), isViewer: false },
    {
      id: cleo.userId,
      name: 'Cléo',
      role: 'member',
      joinedAt: iso(NOW + 120_000),
      isViewer: false,
    },
  ];

  const FieldsSchema = z.object({ name: z.string(), description: z.string().nullable() });

  const fieldsSeenBy = async (session: TestSession, groupId: string) => {
    const res = await session.request(groupPath(groupId));
    expect(res.status).toBe(200);
    const { name, description } = FieldsSchema.parse(await res.json());
    return { name, description };
  };

  const untouched = { name: 'Famille Martin', description: 'Les recettes du dimanche' };

  const groupTables = async () => [
    await scene.db.$count(groups),
    await scene.db.$count(groupMembers),
    await scene.db.$count(groupInvitations),
  ];

  const expectIdentical404 = async (responses: readonly Response[]) => {
    const bodies = await Promise.all(responses.map((res) => res.text()));
    expect(responses.map((res) => [res.status, mediaTypeOf(res)])).toEqual(
      responses.map(() => [404, 'application/problem+json']),
    );
    expect(new Set(bodies).size).toBe(1);
    expect(bodies[0]).not.toContain('Famille Martin');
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

  describe('modifier', () => {
    it('PATCH rend à la propriétaire le détail modifié (200), que les membres voient aussi', async () => {
      const { groupId } = await family();

      const res = await patchGroup(ana, groupId, {
        name: '  Famille Martin-Durand  ',
        description: '  Le dimanche midi  ',
      });

      expect(await received(res)).toEqual({
        status: 200,
        mediaType: 'application/json',
        body: {
          viewerRole: 'owner',
          id: groupId,
          name: 'Famille Martin-Durand',
          description: 'Le dimanche midi',
          members: familyMembers(),
          invitation: { expiresAt: iso(NOW + 7 * 86_400_000) },
        },
      });
      expect(await fieldsSeenBy(bob, groupId)).toEqual({
        name: 'Famille Martin-Durand',
        description: 'Le dimanche midi',
      });
      expect(await listOf(cleo)).toEqual([
        { id: groupId, name: 'Famille Martin-Durand', memberCount: 3, role: 'member' },
      ]);
    });

    it('ne change que le nom quand seul le nom est envoyé', async () => {
      const { groupId } = await family();

      const res = await patchGroup(ana, groupId, { name: 'Cousins' });

      expect(await received(res)).toMatchObject({
        status: 200,
        body: { name: 'Cousins', description: 'Les recettes du dimanche' },
      });
      expect(await fieldsSeenBy(bob, groupId)).toEqual({
        name: 'Cousins',
        description: 'Les recettes du dimanche',
      });
    });

    it.each([
      { label: 'null', description: null },
      { label: 'une chaîne vide', description: '' },
      { label: 'des espaces', description: '   ' },
    ])(
      'retire la description envoyée comme $label, sans toucher au nom',
      async ({ description }) => {
        const { groupId } = await family();

        const res = await patchGroup(ana, groupId, { description });

        expect(await received(res)).toMatchObject({
          status: 200,
          body: { name: 'Famille Martin', description: null },
        });
        expect(await fieldsSeenBy(cleo, groupId)).toEqual({
          name: 'Famille Martin',
          description: null,
        });
      },
    );

    it.each([
      { label: 'une modification vide', body: {} },
      { label: 'une modification sans champ connu', body: { ownerId: 'user-dan' } },
      { label: 'un nom vide', body: { name: '' } },
      { label: 'un nom fait d’espaces', body: { name: '   ' } },
      { label: 'un nom nul', body: { name: null } },
      { label: 'un nom de 61 caractères', body: { name: 'é'.repeat(61) } },
      { label: 'un nom sur deux lignes', body: { name: 'Famille\nMartin' } },
      { label: 'une description de 281 caractères', body: { description: 'é'.repeat(281) } },
      { label: 'une description sur deux lignes', body: { description: 'Ligne une\nLigne deux' } },
    ])('refuse 400 $label, sans rien changer', async ({ body }) => {
      const { groupId } = await family();

      const res = await patchGroup(ana, groupId, body);

      expect(await receivedProblem(res)).toEqual(problemResponse(400));
      expect(await fieldsSeenBy(ana, groupId)).toEqual(untouched);
    });

    it('accepte un nom de 60 caractères et une description de 280', async () => {
      const { groupId } = await family();

      const res = await patchGroup(ana, groupId, {
        name: 'é'.repeat(60),
        description: 'é'.repeat(280),
      });

      expect(res.status).toBe(200);
      expect(await fieldsSeenBy(bob, groupId)).toEqual({
        name: 'é'.repeat(60),
        description: 'é'.repeat(280),
      });
    });

    it('refuse 403 GROUP_OWNER_ONLY à un membre, sans rien changer', async () => {
      const { groupId } = await family();

      const res = await patchGroup(bob, groupId, { name: 'Détourné' });

      expect(await receivedProblem(res)).toEqual(problemResponse(403, 'GROUP_OWNER_ONLY'));
      expect(await fieldsSeenBy(ana, groupId)).toEqual(untouched);
    });

    it('répond la même 404 à un étranger, pour un groupe inconnu et un identifiant non UUID, alors que la propriétaire peut modifier', async () => {
      const { groupId } = await family();

      const refused = [
        await patchGroup(dan, groupId, { name: 'Détourné' }),
        await patchGroup(ana, UNKNOWN_GROUP_ID, { name: 'Détourné' }),
        await patchGroup(ana, 'pas-un-uuid', { name: 'Détourné' }),
      ];
      const accepted = await patchGroup(ana, groupId, { name: 'Cousins' });

      await expectIdentical404(refused);
      expect(accepted.status).toBe(200);
      expect(await fieldsSeenBy(bob, groupId)).toEqual({
        name: 'Cousins',
        description: 'Les recettes du dimanche',
      });
    });
  });

  describe('supprimer', () => {
    it('DELETE supprime le groupe (204) : ses membres en perdent l’accès et son lien ne vaut plus rien', async () => {
      const { groupId, token } = await family();

      const res = await deleteGroup(ana, groupId);

      expect(res.status).toBe(204);
      expect(await res.text()).toBe('');
      expect([
        (await ana.request(groupPath(groupId))).status,
        (await bob.request(groupPath(groupId))).status,
        (await cleo.request(groupPath(groupId))).status,
      ]).toEqual([404, 404, 404]);
      expect([await listOf(ana), await listOf(bob), await listOf(cleo)]).toEqual([[], [], []]);
      expect(
        await receivedProblem(
          await dan.request(invitationPreviewPath, jsonRequest('POST', { token })),
        ),
      ).toEqual(problemResponse(404, 'INVITATION_INVALID'));
      expect(await groupTables()).toEqual([0, 0, 0]);
    });

    it('refuse 403 GROUP_OWNER_ONLY à un membre, sans rien supprimer', async () => {
      const { groupId } = await family();

      const res = await deleteGroup(bob, groupId);

      expect(await receivedProblem(res)).toEqual(problemResponse(403, 'GROUP_OWNER_ONLY'));
      expect(await received(await ana.request(groupPath(groupId)))).toMatchObject({
        status: 200,
        body: { members: familyMembers() },
      });
      expect(await groupTables()).toEqual([1, 3, 1]);
    });

    it('répond la même 404 à un étranger, pour un groupe inconnu, un identifiant non UUID et un groupe déjà supprimé', async () => {
      const { groupId } = await family();

      const refused = [
        await deleteGroup(dan, groupId),
        await deleteGroup(ana, UNKNOWN_GROUP_ID),
        await deleteGroup(ana, 'pas-un-uuid'),
      ];
      const accepted = await deleteGroup(ana, groupId);
      const again = await deleteGroup(ana, groupId);

      await expectIdentical404([...refused, again]);
      expect(accepted.status).toBe(204);
    });
  });

  describe('accès et débit', () => {
    it.each([
      { label: 'modifier', init: () => jsonRequest('PATCH', { name: 'Détourné' }) },
      { label: 'supprimer', init: (): RequestInit => ({ method: 'DELETE' }) },
    ])('refuse 401 sans session : $label, sans rien changer', async ({ init }) => {
      const { groupId } = await family();

      const res = await scene.app.request(groupPath(groupId), browserRequest(init()));

      expect(await receivedProblem(res)).toEqual(problemResponse(401));
      expect(await fieldsSeenBy(ana, groupId)).toEqual(untouched);
      expect(await groupTables()).toEqual([1, 3, 1]);
    });

    it('limite modifications et suppressions au budget d’écriture : 429 à la 61ᵉ requête de la minute pour une IP', async () => {
      const statuses = [];
      for (let index = 0; index < 60; index++) {
        const res =
          index % 2 === 0
            ? await patchGroup(dan, UNKNOWN_GROUP_ID, { name: 'Détourné' }, '192.0.2.44')
            : await deleteGroup(dan, UNKNOWN_GROUP_ID, '192.0.2.44');
        statuses.push(res.status);
      }
      const blocked = await deleteGroup(dan, UNKNOWN_GROUP_ID, '192.0.2.44');
      const otherIp = await patchGroup(dan, UNKNOWN_GROUP_ID, { name: 'Détourné' }, '198.51.100.9');

      expect(statuses).toEqual(Array<number>(60).fill(404));
      expect(blocked.headers.get('retry-after')).toBe(retryAfterAt(now));
      expect(await receivedProblem(blocked)).toEqual(problemResponse(429));
      expect(otherIp.status).toBe(404);
    });
  });
});
