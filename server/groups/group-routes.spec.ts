import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { UserIdSchema } from '../auth/auth-service.js';
import { aCreateGroupInput } from '../testing/group-builder.js';
import {
  createGroup,
  groupPath,
  groupScene,
  groupsPath,
  type GroupScene,
  jsonRequest,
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

const ProblemSchema = z.object({
  type: z.string(),
  status: z.number(),
  code: z.string().optional(),
});

const mediaTypeOf = (res: Response) => res.headers.get('content-type')?.split(';')[0] ?? null;

async function received(res: Response) {
  const body: unknown = await res.json();
  return { status: res.status, mediaType: mediaTypeOf(res), body };
}

async function receivedProblem(res: Response) {
  const body: unknown = await res.json();
  const parsed = ProblemSchema.safeParse(body);
  return { status: res.status, mediaType: mediaTypeOf(res), body: parsed.data ?? body };
}

const problemResponse = (status: number, code?: string) => ({
  status,
  mediaType: 'application/problem+json',
  body: { type: 'about:blank', status, ...(code === undefined ? {} : { code }) },
});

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
