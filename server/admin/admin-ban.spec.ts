import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { GetSessionResponseSchema } from '../../src/app/core/models/session.model.js';
import type { Clock } from '../rate-limit.js';
import { adminScene, anAdminUser, openAdminSession, type AdminScene } from '../testing/admin.js';
import { aCommentInput } from '../testing/comment-builder.js';
import { CookieJar } from '../testing/cookies.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { aTestUser, openSession, type TestSession, type TestUser } from '../testing/session.js';

const NOW = Date.UTC(2026, 10, 8, 12, 0, 0);
const DAY_MS = 86_400_000;
const AT = '2026-11-08T12:00:00.000Z';
const frozenClock: Clock = { now: () => NOW };

const BOB = aTestUser({ name: 'Bob', email: 'bob@famille.example' });
const EVE = anAdminUser({ name: 'Eve', email: 'eve@famille.example' });

const banPath = (id: string) => `/api/admin/accounts/${encodeURIComponent(id)}/ban`;

const jsonRequest = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const banBody = (overrides: Record<string, unknown> = {}) => ({
  reason: 'Spam répété',
  durationDays: 7,
  ...overrides,
});

const ban = (admin: TestSession, id: string, body: unknown = banBody()) =>
  admin.request(banPath(id), jsonRequest('POST', body));

const unban = (admin: TestSession, id: string) => admin.request(banPath(id), { method: 'DELETE' });

const ItemSchema = z.looseObject({
  id: z.string(),
  status: z.unknown(),
  activeSessions: z.number(),
});
const PageSchema = z.object({ items: z.array(ItemSchema) });

async function accountOf(admin: TestSession, id: string) {
  const res = await admin.request('/api/admin/accounts');
  expect(res.status).toBe(200);
  const item = PageSchema.parse(await res.json()).items.find((candidate) => candidate.id === id);
  assert(item, `compte ${id} absent de la liste`);
  return { status: item.status, activeSessions: item.activeSessions };
}

async function problemOf(res: Response) {
  const body: unknown = await res.json();
  return {
    status: res.status,
    problemJson: res.headers.get('content-type')?.includes('application/problem+json') ?? false,
    body,
  };
}

async function sessionEmailOf(scene: AdminScene, cookie: string) {
  const res = await scene.app.request('/api/auth/get-session', { headers: { cookie } });
  return GetSessionResponseSchema.parse(await res.json())?.user.email;
}

/** Connexion par mot de passe depuis un navigateur neuf : rend la réponse et les cookies posés. */
async function signInWithPassword(scene: AdminScene, user: TestUser) {
  const res = await scene.app.request(
    '/api/auth/sign-in/email',
    jsonRequest('POST', { email: user.email, password: user.password }),
  );
  const jar = new CookieJar();
  jar.store(res);
  return { res, cookie: jar.header() };
}

describe('POST et DELETE /api/admin/accounts/:id/ban — bannir et débannir', () => {
  let scene: AdminScene;
  let admin: TestSession;
  let bob: TestSession;

  beforeEach(async () => {
    scene = await adminScene(frozenClock);
    admin = await openAdminSession(scene);
    bob = await openSession(scene, BOB);
  });

  afterEach(async () => {
    await scene.dispose();
  });

  it('bannit un compte avec motif et durée, et révoque toutes ses sessions', async () => {
    const second = await signInWithPassword(scene, BOB);
    expect(await sessionEmailOf(scene, second.cookie)).toBe(BOB.email);

    const res = await ban(admin, bob.userId);

    expect(res.status).toBe(204);
    expect(await sessionEmailOf(scene, bob.cookie)).toBeUndefined();
    expect(await sessionEmailOf(scene, second.cookie)).toBeUndefined();
    expect(await accountOf(admin, bob.userId)).toEqual({
      status: { kind: 'banned', reason: 'Spam répété', expiresAt: '2026-11-15T12:00:00.000Z' },
      activeSessions: 0,
    });
  });

  it.each([1, 30])('fixe l’échéance à %i jour(s) après maintenant', async (durationDays) => {
    const res = await ban(admin, bob.userId, banBody({ durationDays }));

    expect(res.status).toBe(204);
    expect(await accountOf(admin, bob.userId)).toMatchObject({
      status: { kind: 'banned', expiresAt: new Date(NOW + durationDays * DAY_MS).toISOString() },
    });
  });

  it('bannit sans limite', async () => {
    const res = await ban(admin, bob.userId, banBody({ durationDays: null }));

    expect(res.status).toBe(204);
    expect(await accountOf(admin, bob.userId)).toMatchObject({
      status: { kind: 'banned', reason: 'Spam répété', expiresAt: null },
    });
  });

  it('accepte un motif de 200 caractères, rogné', async () => {
    const reason = 'm'.repeat(200);

    const res = await ban(admin, bob.userId, banBody({ reason: `  ${reason}  ` }));

    expect(res.status).toBe(204);
    expect(await accountOf(admin, bob.userId)).toMatchObject({
      status: { kind: 'banned', reason },
    });
  });

  it('remplace motif et échéance d’un compte déjà banni', async () => {
    expect((await ban(admin, bob.userId)).status).toBe(204);

    const res = await ban(admin, bob.userId, { reason: 'Insultes', durationDays: null });

    expect(res.status).toBe(204);
    expect(await accountOf(admin, bob.userId)).toMatchObject({
      status: { kind: 'banned', reason: 'Insultes', expiresAt: null },
    });
  });

  it.each([
    ['bannir', ban],
    ['débannir', unban],
  ])('refuse 403 SELF_TARGET de %s son propre compte, sans rien modifier', async (_label, act) => {
    const res = await act(admin, admin.userId);

    expect(await problemOf(res)).toMatchObject({
      status: 403,
      problemJson: true,
      body: {
        status: 403,
        code: 'SELF_TARGET',
        title: 'Action impossible sur votre propre compte',
      },
    });
    expect(await sessionEmailOf(scene, admin.cookie)).toBe(admin.email);
    expect(await accountOf(admin, admin.userId)).toMatchObject({ status: { kind: 'active' } });
  });

  it.each([
    ['bannir', ban],
    ['débannir', unban],
  ])('refuse 403 ADMIN_TARGET de %s un autre admin, sans rien modifier', async (_label, act) => {
    const eve = await openAdminSession(scene, EVE);

    const res = await act(admin, eve.userId);

    expect(await problemOf(res)).toMatchObject({
      status: 403,
      problemJson: true,
      body: {
        status: 403,
        code: 'ADMIN_TARGET',
        title: 'Action impossible sur un compte administrateur',
      },
    });
    expect(await sessionEmailOf(scene, eve.cookie)).toBe(EVE.email);
    expect(await accountOf(admin, eve.userId)).toMatchObject({ status: { kind: 'active' } });
  });

  it.each([
    ['bannir', ban, 'admin-account-ban'],
    ['débannir', unban, 'admin-account-unban'],
  ] as const)(
    'refuse 404 de %s un compte inconnu, refus journalisé',
    async (_label, act, action) => {
      const res = await act(admin, 'compte-inconnu');

      expect(await problemOf(res)).toMatchObject({
        status: 404,
        problemJson: true,
        body: { status: 404 },
      });
      expect(scene.securityLog.events.at(-1)).toEqual({
        action,
        outcome: 'refused',
        actorId: admin.userId,
        targetId: 'compte-inconnu',
        at: AT,
      });
    },
  );

  it.each([
    ['un motif vide', banBody({ reason: '' })],
    ['un motif fait d’espaces', banBody({ reason: '   ' })],
    ['un motif de plus de 200 caractères', banBody({ reason: 'm'.repeat(201) })],
    ['un motif absent', { durationDays: 7 }],
    ['une durée hors 1, 7, 30 ou sans limite', banBody({ durationDays: 3 })],
    ['une durée en texte', banBody({ durationDays: '7' })],
    ['une durée absente', { reason: 'Spam répété' }],
    ['un champ en trop', banBody({ role: 'admin' })],
  ])('refuse 400 %s, sans rien modifier', async (_label, body) => {
    const res = await ban(admin, bob.userId, body);

    expect(await problemOf(res)).toMatchObject({
      status: 400,
      problemJson: true,
      body: { status: 400 },
    });
    expect(await sessionEmailOf(scene, bob.cookie)).toBe(BOB.email);
    expect(await accountOf(admin, bob.userId)).toMatchObject({ status: { kind: 'active' } });
  });

  it('débannit et rétablit la connexion par mot de passe', async () => {
    expect((await ban(admin, bob.userId, banBody({ durationDays: null }))).status).toBe(204);
    const refused = await signInWithPassword(scene, BOB);
    expect(refused.res.status).toBe(403);
    expect(await refused.res.json()).toMatchObject({ code: 'BANNED_USER' });

    const res = await unban(admin, bob.userId);

    expect(res.status).toBe(204);
    expect(await accountOf(admin, bob.userId)).toMatchObject({ status: { kind: 'active' } });
    const accepted = await signInWithPassword(scene, BOB);
    expect(accepted.res.status).toBe(200);
    expect(await sessionEmailOf(scene, accepted.cookie)).toBe(BOB.email);
  });

  it('répond 204 au débannissement d’un compte non banni, sans couper ses sessions', async () => {
    const res = await unban(admin, bob.userId);

    expect(res.status).toBe(204);
    expect(await sessionEmailOf(scene, bob.cookie)).toBe(BOB.email);
    expect(await accountOf(admin, bob.userId)).toEqual({
      status: { kind: 'active' },
      activeSessions: 1,
    });
  });

  it('garde visibles les recettes et commentaires d’un compte banni', async () => {
    const created = await bob.request('/api/recipes', jsonRequest('POST', aCreateRecipeInput()));
    expect(created.status).toBe(201);
    const recipe = z.object({ id: z.string(), title: z.string() }).parse(await created.json());
    const comment = aCommentInput({ body: 'Recette de famille, toujours réussie.' });
    const posted = await bob.request(
      `/api/recipes/${recipe.id}/comments`,
      jsonRequest('POST', comment),
    );
    expect(posted.status).toBe(201);

    expect((await ban(admin, bob.userId, banBody({ durationDays: null }))).status).toBe(204);

    const read = await scene.app.request(`/api/recipes/${recipe.id}`);
    expect(read.status).toBe(200);
    expect(await read.json()).toMatchObject({ id: recipe.id, title: recipe.title });
    const comments = await scene.app.request(`/api/recipes/${recipe.id}/comments`);
    expect(comments.status).toBe(200);
    expect(await comments.json()).toMatchObject({
      items: [{ body: comment.body, authorName: 'Bob' }],
    });
  });

  it('journalise bannissement et débannissement avec acteur et cible, sans motif', async () => {
    const start = scene.securityLog.events.length;

    await ban(admin, bob.userId);
    await unban(admin, bob.userId);

    expect(scene.securityLog.events.slice(start)).toEqual([
      {
        action: 'admin-account-ban',
        outcome: 'succeeded',
        actorId: admin.userId,
        targetId: bob.userId,
        at: AT,
      },
      {
        action: 'admin-account-unban',
        outcome: 'succeeded',
        actorId: admin.userId,
        targetId: bob.userId,
        at: AT,
      },
    ]);
  });

  it('journalise le refus de se bannir soi-même avec acteur et cible', async () => {
    const start = scene.securityLog.events.length;

    await ban(admin, admin.userId);

    expect(scene.securityLog.events.slice(start)).toEqual([
      {
        action: 'admin-account-ban',
        outcome: 'refused',
        actorId: admin.userId,
        targetId: admin.userId,
        at: AT,
      },
    ]);
  });
});
