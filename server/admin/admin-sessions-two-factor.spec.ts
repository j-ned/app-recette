import { eq } from 'drizzle-orm';
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { GetSessionResponseSchema } from '../../src/app/core/models/session.model.js';
import { twoFactors } from '../db/schema.js';
import type { Clock } from '../rate-limit.js';
import { adminScene, anAdminUser, openAdminSession, type AdminScene } from '../testing/admin.js';
import { CookieJar } from '../testing/cookies.js';
import {
  aTestUser,
  browserRequest,
  openSession,
  type TestSession,
  type TestUser,
} from '../testing/session.js';
import { totpCodeFor } from '../testing/totp.js';

const NOW = Date.UTC(2026, 10, 8, 12, 0, 0);
const AT = '2026-11-08T12:00:00.000Z';
const frozenClock: Clock = { now: () => NOW };

const BOB = aTestUser({ name: 'Bob', email: 'bob@famille.example' });
const CARL = aTestUser({
  name: 'Carl',
  email: 'carl@famille.example',
  password: 'pain-perdu-du-matin',
});
const EVE = anAdminUser({ name: 'Eve', email: 'eve@famille.example' });

const accountPath = (id: string) => `/api/admin/accounts/${encodeURIComponent(id)}`;

const revokeSessions = (admin: TestSession, id: string) =>
  admin.request(`${accountPath(id)}/sessions`, { method: 'DELETE' });

const removeTwoFactor = (admin: TestSession, id: string) =>
  admin.request(`${accountPath(id)}/two-factor`, { method: 'DELETE' });

const jsonRequest = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const ItemSchema = z.looseObject({
  id: z.string(),
  status: z.unknown(),
  twoFactorEnabled: z.boolean(),
  activeSessions: z.number(),
});
const PageSchema = z.object({ items: z.array(ItemSchema) });

async function accountOf(admin: TestSession, id: string) {
  const res = await admin.request('/api/admin/accounts');
  expect(res.status).toBe(200);
  const item = PageSchema.parse(await res.json()).items.find((candidate) => candidate.id === id);
  assert(item, `compte ${id} absent de la liste`);
  return {
    status: item.status,
    twoFactorEnabled: item.twoFactorEnabled,
    activeSessions: item.activeSessions,
  };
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

/** Connexion par mot de passe depuis un navigateur neuf : rend la réponse et ses cookies. */
async function signInWithPassword(scene: AdminScene, user: TestUser) {
  const res = await scene.app.request(
    '/api/auth/sign-in/email',
    jsonRequest('POST', { email: user.email, password: user.password }),
  );
  const jar = new CookieJar();
  jar.store(res);
  return { res, jar };
}

const fromJar = (scene: AdminScene, jar: CookieJar, path: string, body: unknown) =>
  scene.app.request(path, browserRequest(jsonRequest('POST', body), { cookie: jar.header() }));

/** Activation comme depuis l’espace personnel : mot de passe, puis premier code. */
async function enableTwoFactor(scene: AdminScene, user: TestUser, jar: CookieJar): Promise<string> {
  const enable = await fromJar(scene, jar, '/api/auth/two-factor/enable', {
    password: user.password,
  });
  assert(enable.status === 200, `activation de la 2FA refusée (${String(enable.status)})`);
  jar.store(enable);
  const { totpURI } = z.object({ totpURI: z.string() }).parse(await enable.json());
  const confirm = await fromJar(scene, jar, '/api/auth/two-factor/verify-totp', {
    code: totpCodeFor(totpURI),
  });
  assert(confirm.status === 200, `confirmation de la 2FA refusée (${String(confirm.status)})`);
  jar.store(confirm);
  return totpURI;
}

/**
 * Un compte à double authentification active, avec deux sessions ouvertes : l’activation ferme
 * les sessions antérieures, la seconde passe donc le défi.
 */
async function withTwoFactor(scene: AdminScene, user: TestUser) {
  const { userId } = await openSession(scene, user);
  const { jar } = await signInWithPassword(scene, user);
  const totpURI = await enableTwoFactor(scene, user, jar);
  const second = await signInWithPassword(scene, user);
  const passed = await fromJar(scene, second.jar, '/api/auth/two-factor/verify-totp', {
    code: totpCodeFor(totpURI),
  });
  assert(passed.status === 200, `second facteur refusé (${String(passed.status)})`);
  second.jar.store(passed);
  return { first: { userId, cookie: jar.header() }, second: second.jar };
}

const twoFactorRowsOf = (scene: AdminScene, userId: string) =>
  scene.db.select({ id: twoFactors.id }).from(twoFactors).where(eq(twoFactors.userId, userId));

describe('DELETE /api/admin/accounts/:id/sessions et /two-factor — sessions et second facteur', () => {
  let scene: AdminScene;
  let admin: TestSession;

  beforeEach(async () => {
    scene = await adminScene(frozenClock);
    admin = await openAdminSession(scene);
  });

  afterEach(async () => {
    await scene.dispose();
  });

  it('révoque toutes les sessions d’un compte, déconnecté à sa requête suivante', async () => {
    const bob = await openSession(scene, BOB);
    const second = await signInWithPassword(scene, BOB);
    expect(await sessionEmailOf(scene, second.jar.header())).toBe(BOB.email);

    const res = await revokeSessions(admin, bob.userId);

    expect(res.status).toBe(204);
    expect(await sessionEmailOf(scene, bob.cookie)).toBeUndefined();
    expect(await sessionEmailOf(scene, second.jar.header())).toBeUndefined();
    expect(await sessionEmailOf(scene, admin.cookie)).toBe(admin.email);
    expect(await accountOf(admin, bob.userId)).toEqual({
      status: { kind: 'active' },
      twoFactorEnabled: false,
      activeSessions: 0,
    });
  });

  it('laisse le compte se reconnecter après la révocation de ses sessions', async () => {
    const bob = await openSession(scene, BOB);
    expect((await revokeSessions(admin, bob.userId)).status).toBe(204);

    const again = await signInWithPassword(scene, BOB);

    expect(again.res.status).toBe(200);
    expect(await sessionEmailOf(scene, again.jar.header())).toBe(BOB.email);
  });

  it('répond 204 à la révocation d’un compte sans session', async () => {
    const bob = await openSession(scene, BOB);
    await bob.signOut();

    const res = await revokeSessions(admin, bob.userId);

    expect(res.status).toBe(204);
    expect(await accountOf(admin, bob.userId)).toMatchObject({ activeSessions: 0 });
  });

  it('retire la 2FA : secret et codes effacés, sessions révoquées', async () => {
    const { first, second } = await withTwoFactor(scene, BOB);
    const carl = await withTwoFactor(scene, CARL);
    expect(await twoFactorRowsOf(scene, first.userId)).toHaveLength(1);
    expect(await sessionEmailOf(scene, first.cookie)).toBe(BOB.email);
    expect(await sessionEmailOf(scene, second.header())).toBe(BOB.email);

    const res = await removeTwoFactor(admin, first.userId);

    expect(res.status).toBe(204);
    expect(await twoFactorRowsOf(scene, first.userId)).toEqual([]);
    expect(await sessionEmailOf(scene, first.cookie)).toBeUndefined();
    expect(await sessionEmailOf(scene, second.header())).toBeUndefined();
    expect(await accountOf(admin, first.userId)).toEqual({
      status: { kind: 'active' },
      twoFactorEnabled: false,
      activeSessions: 0,
    });
    expect(await twoFactorRowsOf(scene, carl.first.userId)).toHaveLength(1);
    expect(await sessionEmailOf(scene, carl.first.cookie)).toBe(CARL.email);
    expect(await accountOf(admin, carl.first.userId)).toMatchObject({ twoFactorEnabled: true });
  });

  it('laisse le compte se reconnecter par mot de passe sans défi, puis réactiver la 2FA', async () => {
    const { first } = await withTwoFactor(scene, BOB);
    const challenged = await signInWithPassword(scene, BOB);
    expect(await challenged.res.json()).toMatchObject({ twoFactorRedirect: true });
    expect((await removeTwoFactor(admin, first.userId)).status).toBe(204);

    const signIn = await signInWithPassword(scene, BOB);

    expect(signIn.res.status).toBe(200);
    expect(await signIn.res.json()).not.toHaveProperty('twoFactorRedirect');
    expect(await sessionEmailOf(scene, signIn.jar.header())).toBe(BOB.email);

    await enableTwoFactor(scene, BOB, signIn.jar);

    expect(await accountOf(admin, first.userId)).toMatchObject({ twoFactorEnabled: true });
    expect(await twoFactorRowsOf(scene, first.userId)).toHaveLength(1);
    const challengedAgain = await signInWithPassword(scene, BOB);
    expect(await challengedAgain.res.json()).toMatchObject({ twoFactorRedirect: true });
  });

  it('refuse 409 TWO_FACTOR_NOT_ENABLED un compte sans 2FA, sans couper ses sessions', async () => {
    const bob = await openSession(scene, BOB);

    const res = await removeTwoFactor(admin, bob.userId);

    expect(await problemOf(res)).toMatchObject({
      status: 409,
      problemJson: true,
      body: { status: 409, code: 'TWO_FACTOR_NOT_ENABLED' },
    });
    expect(await sessionEmailOf(scene, bob.cookie)).toBe(BOB.email);
    expect(await accountOf(admin, bob.userId)).toEqual({
      status: { kind: 'active' },
      twoFactorEnabled: false,
      activeSessions: 1,
    });
  });

  describe.each([
    ['révoquer les sessions', revokeSessions, 'admin-sessions-revoke'],
    ['retirer la 2FA', removeTwoFactor, 'admin-two-factor-remove'],
  ] as const)('%s', (_label, act, action) => {
    it('refuse 403 SELF_TARGET sur son propre compte, sans rien modifier', async () => {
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
    });

    it('refuse 403 ADMIN_TARGET sur un autre admin, sans rien modifier', async () => {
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
      expect(await accountOf(admin, eve.userId)).toMatchObject({ activeSessions: 1 });
    });

    it('refuse 404 un compte inconnu, refus journalisé', async () => {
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
    });
  });

  it('journalise révocation et retrait avec acteur et cible, et le refus d’une 2FA inactive', async () => {
    const { first: bob } = await withTwoFactor(scene, BOB);
    const start = scene.securityLog.events.length;

    await revokeSessions(admin, bob.userId);
    await removeTwoFactor(admin, bob.userId);
    await removeTwoFactor(admin, bob.userId);

    const event = { actorId: admin.userId, targetId: bob.userId, at: AT };
    expect(scene.securityLog.events.slice(start)).toEqual([
      { action: 'admin-sessions-revoke', outcome: 'succeeded', ...event },
      { action: 'admin-two-factor-remove', outcome: 'succeeded', ...event },
      { action: 'admin-two-factor-remove', outcome: 'refused', ...event },
    ]);
  });
});
