import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { Clock } from '../rate-limit.js';
import {
  adminScene,
  aSeededAccount,
  insertAccounts,
  insertSessions,
  openAdminSession,
  type AdminScene,
  type SeededAccount,
} from '../testing/admin.js';
import { aTestUser, openSession, type TestSession } from '../testing/session.js';

const NOW = Date.UTC(2026, 10, 8, 12, 0, 0);
const DAY_MS = 86_400_000;
const frozenClock: Clock = { now: () => NOW };

const ACCOUNTS = '/api/admin/accounts';

const PageBodySchema = z.object({
  items: z.array(z.looseObject({ id: z.string(), email: z.string() })),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
});

const seededOn = (day: number, overrides: Partial<SeededAccount> = {}) =>
  aSeededAccount({
    id: `user-${String(day)}`,
    name: `Membre ${String(day)}`,
    email: `membre${String(day)}@famille.example`,
    createdAt: new Date(Date.UTC(2025, 0, day, 10, 0, 0)),
    ...overrides,
  });

async function pageOf(admin: TestSession, query = '') {
  const res = await admin.request(`${ACCOUNTS}${query}`);
  expect(res.status).toBe(200);
  return PageBodySchema.parse(await res.json());
}

describe('GET /api/admin/accounts — liste des comptes', () => {
  let scene: AdminScene;

  beforeEach(async () => {
    scene = await adminScene(frozenClock);
  });

  afterEach(async () => {
    await scene.dispose();
  });

  it('liste les comptes du plus récent au plus ancien, 20 par page, avec le total', async () => {
    const admin = await openAdminSession(scene);
    const days = Array.from({ length: 22 }, (_, index) => index + 1);
    await insertAccounts(
      scene.db,
      days.map((day) => seededOn(day)),
    );
    const newestFirst = [...days].reverse().map((day) => `membre${String(day)}@famille.example`);

    const first = await pageOf(admin);
    const second = await pageOf(admin, '?page=2');

    expect(first.items.map((item) => item.email)).toEqual([
      admin.email,
      ...newestFirst.slice(0, 19),
    ]);
    expect(second.items.map((item) => item.email)).toEqual(newestFirst.slice(19));
    expect({ ...first, items: first.items.length }).toEqual({
      items: 20,
      total: 23,
      page: 1,
      pageSize: 20,
    });
    expect({ ...second, items: second.items.length }).toEqual({
      items: 3,
      total: 23,
      page: 2,
      pageSize: 20,
    });
  });

  it('rend une page vide au-delà du total', async () => {
    const admin = await openAdminSession(scene);
    await insertAccounts(scene.db, [seededOn(1)]);

    expect(await pageOf(admin, '?page=3')).toEqual({ items: [], total: 2, page: 3, pageSize: 20 });
  });

  it('cherche sans tenir compte de la casse dans l’email ou le nom', async () => {
    const admin = await openAdminSession(scene);
    await insertAccounts(scene.db, [
      seededOn(1, { name: 'Ana', email: 'a.martin@famille.example' }),
      seededOn(2, { name: 'Jeanne', email: 'jeanne.ana@famille.example' }),
      seededOn(3, { name: 'Bob', email: 'bob@famille.example' }),
    ]);

    const page = await pageOf(admin, '?q=ANA');

    expect(page.items.map((item) => item.email)).toEqual([
      'jeanne.ana@famille.example',
      'a.martin@famille.example',
    ]);
    expect(page.total).toBe(2);
  });

  it('ignore une recherche faite d’espaces', async () => {
    const admin = await openAdminSession(scene);
    await insertAccounts(scene.db, [seededOn(1)]);

    expect((await pageOf(admin, '?q=%20%20')).total).toBe(2);
  });

  it('rend nom, email, inscription, rôle, état, 2FA et sessions actives de chaque compte', async () => {
    const admin = await openAdminSession(scene);
    await insertAccounts(scene.db, [
      seededOn(1, {
        id: 'user-bob',
        name: 'Bob',
        email: 'bob@famille.example',
        banned: true,
        banReason: 'Spam répété',
        banExpires: new Date(NOW + 7 * DAY_MS),
      }),
      seededOn(2, {
        id: 'user-cleo',
        name: 'Cléo',
        email: 'cleo@famille.example',
        twoFactorEnabled: true,
      }),
      seededOn(3, { id: 'user-dan', name: 'Dan', email: 'dan@famille.example' }),
    ]);
    await insertSessions(scene.db, 'user-dan', [
      new Date(NOW + DAY_MS),
      new Date(NOW + 2 * DAY_MS),
      new Date(NOW - 60_000),
    ]);

    const { items } = await pageOf(admin);

    expect(items.filter((item) => item.id !== admin.userId)).toEqual([
      {
        id: 'user-dan',
        name: 'Dan',
        email: 'dan@famille.example',
        createdAt: '2025-01-03T10:00:00.000Z',
        role: 'user',
        status: { kind: 'active' },
        twoFactorEnabled: false,
        activeSessions: 2,
        self: false,
        manageable: true,
      },
      {
        id: 'user-cleo',
        name: 'Cléo',
        email: 'cleo@famille.example',
        createdAt: '2025-01-02T10:00:00.000Z',
        role: 'user',
        status: { kind: 'active' },
        twoFactorEnabled: true,
        activeSessions: 0,
        self: false,
        manageable: true,
      },
      {
        id: 'user-bob',
        name: 'Bob',
        email: 'bob@famille.example',
        createdAt: '2025-01-01T10:00:00.000Z',
        role: 'user',
        status: {
          kind: 'banned',
          reason: 'Spam répété',
          expiresAt: '2026-11-15T12:00:00.000Z',
        },
        twoFactorEnabled: false,
        activeSessions: 0,
        self: false,
        manageable: true,
      },
    ]);
  });

  it('montre actif un compte dont le bannissement est échu', async () => {
    const admin = await openAdminSession(scene);
    await insertAccounts(scene.db, [
      seededOn(1, { banned: true, banReason: 'Spam', banExpires: new Date(NOW - 1) }),
    ]);

    const { items } = await pageOf(admin);

    expect(items.find((item) => item.id === 'user-1')).toMatchObject({
      status: { kind: 'active' },
    });
  });

  it('marque le compte de l’admin lui-même et les admins comme non gérables', async () => {
    const admin = await openAdminSession(scene);
    await insertAccounts(scene.db, [
      seededOn(1, { id: 'user-eve', name: 'Eve', email: 'eve@famille.example', role: 'admin' }),
      seededOn(2, { id: 'user-bob', name: 'Bob', email: 'bob@famille.example' }),
    ]);

    const { items } = await pageOf(admin);

    expect(items.map(({ id, role, self, manageable }) => ({ id, role, self, manageable }))).toEqual(
      [
        { id: admin.userId, role: 'admin', self: true, manageable: false },
        { id: 'user-bob', role: 'user', self: false, manageable: true },
        { id: 'user-eve', role: 'admin', self: false, manageable: false },
      ],
    );
    expect(items[0]).toMatchObject({ activeSessions: 1, status: { kind: 'active' } });
  });

  it.each([
    ['une page nulle', '?page=0'],
    ['une page négative', '?page=-1'],
    ['une page décimale', '?page=1.5'],
    ['une page non numérique', '?page=deux'],
    ['une page au-delà de 10 000', '?page=10001'],
    ['une recherche de plus de 100 caractères', `?q=${'a'.repeat(101)}`],
  ])('refuse 400 %s', async (_label, query) => {
    const admin = await openAdminSession(scene);

    const res = await admin.request(`${ACCOUNTS}${query}`);

    expect(res.status).toBe(400);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
  });

  it('accepte la page 10 000 et une recherche de 100 caractères', async () => {
    const admin = await openAdminSession(scene);

    const res = await admin.request(`${ACCOUNTS}?page=10000&q=${'a'.repeat(100)}`);

    expect(res.status).toBe(200);
  });

  it('ne laisse aucune réponse en cache', async () => {
    const admin = await openAdminSession(scene);

    const res = await admin.request(ACCOUNTS);

    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('journalise la consultation sans terme de recherche ni email, et le refus d’un non-admin', async () => {
    const admin = await openAdminSession(scene);
    const ana = await openSession(scene, aTestUser({ name: 'Ana', email: 'ana@famille.example' }));
    const start = scene.securityLog.events.length;

    await admin.request(`${ACCOUNTS}?q=ana`);
    await ana.request(ACCOUNTS);

    expect(scene.securityLog.events.slice(start)).toEqual([
      {
        action: 'admin-accounts-list',
        outcome: 'succeeded',
        actorId: admin.userId,
        at: '2026-11-08T12:00:00.000Z',
      },
      {
        action: 'admin-accounts-list',
        outcome: 'refused',
        actorId: ana.userId,
        at: '2026-11-08T12:00:00.000Z',
      },
    ]);
  });

  it('répond 429 au-delà de 60 requêtes admin par minute et par IP', async () => {
    const admin = await openAdminSession(scene);
    const fromIp = { headers: { 'x-forwarded-for': '203.0.113.9' } };
    for (let request = 0; request < 60; request += 1) {
      expect((await admin.request(ACCOUNTS, fromIp)).status).toBe(200);
    }

    const res = await admin.request(ACCOUNTS, fromIp);

    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).not.toBeNull();
  });
});
