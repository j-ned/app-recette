import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { assignRole } from './role-assignment.js';
import {
  adminScene,
  anAdminUser,
  openAdminSession,
  roleOf,
  type AdminScene,
} from '../testing/admin.js';
import { aTestUser, browserRequest, openSession, type TestSession } from '../testing/session.js';

const ADMIN_ROUTES = [
  { method: 'GET', path: '/api/admin/accounts' },
  { method: 'POST', path: '/api/admin/accounts/user-bob/ban' },
  { method: 'DELETE', path: '/api/admin/accounts/user-bob/ban' },
  { method: 'DELETE', path: '/api/admin/accounts/user-bob/sessions' },
  { method: 'DELETE', path: '/api/admin/accounts/user-bob/two-factor' },
  { method: 'DELETE', path: '/api/admin/accounts/user-bob' },
] as const;

const BETTER_AUTH_ADMIN_PATHS = [
  '/admin/set-role',
  '/admin/get-user',
  '/admin/create-user',
  '/admin/update-user',
  '/admin/list-users',
  '/admin/list-user-sessions',
  '/admin/unban-user',
  '/admin/ban-user',
  '/admin/impersonate-user',
  '/admin/stop-impersonating',
  '/admin/revoke-user-session',
  '/admin/revoke-user-sessions',
  '/admin/remove-user',
  '/admin/set-user-password',
  '/admin/has-permission',
  '/admin',
  '/admin/inconnu',
] as const;

const jsonRequest = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

async function problemOf(res: Response) {
  const body: unknown = await res.json();
  return {
    status: res.status,
    problemJson: res.headers.get('content-type')?.includes('application/problem+json') ?? false,
    body,
  };
}

const aProblem = (status: number) => ({ status, problemJson: true, body: { status } });

describe('Rôle des comptes et accès à l’administration', () => {
  let scene: AdminScene;

  beforeEach(async () => {
    scene = await adminScene();
  });

  afterEach(async () => {
    await scene.dispose();
  });

  it('donne le rôle user à un compte inscrit, et get-session l’expose', async () => {
    const ana = await openSession(scene);

    const res = await ana.request('/api/auth/get-session');

    expect(await res.json()).toMatchObject({ user: { email: ana.email, role: 'user' } });
    expect(await roleOf(scene.db, ana.email)).toBe('user');
  });

  it('refuse un rôle admin envoyé à l’inscription, sans créer de compte', async () => {
    const res = await scene.app.request(
      '/api/auth/sign-up/email',
      jsonRequest('POST', { ...aTestUser(), role: 'admin', callbackURL: '/' }),
    );

    expect(res.status).toBe(400);
    expect(await roleOf(scene.db, aTestUser().email)).toBeUndefined();
  });

  it('refuse un rôle envoyé à update-user, rôle inchangé', async () => {
    const ana = await openSession(scene);

    const res = await ana.request(
      '/api/auth/update-user',
      jsonRequest('POST', { name: 'Ana', role: 'admin' }),
    );

    expect(res.status).toBe(400);
    expect(await roleOf(scene.db, ana.email)).toBe('user');
  });

  it.each(ADMIN_ROUTES)('refuse 401 $method $path sans session', async ({ method, path }) => {
    const res = await scene.app.request(path, browserRequest({ method }));

    expect(await problemOf(res)).toMatchObject(aProblem(401));
  });

  it.each(ADMIN_ROUTES)('refuse 403 $method $path à un compte user', async ({ method, path }) => {
    const ana = await openSession(scene);

    const res = await ana.request(path, { method });

    expect(await problemOf(res)).toMatchObject(aProblem(403));
  });

  it('refuse 403 avant de valider la requête d’un non-admin', async () => {
    const ana = await openSession(scene);

    const res = await ana.request('/api/admin/accounts?page=0&q=' + 'a'.repeat(101));

    expect(await problemOf(res)).toMatchObject(aProblem(403));
  });

  it('refuse 403 avant de lire le corps du bannissement d’un non-admin', async () => {
    const ana = await openSession(scene);

    const res = await ana.request(
      '/api/admin/accounts/user-bob/ban',
      jsonRequest('POST', { reason: '', durationDays: 3, role: 'admin' }),
    );

    expect(await problemOf(res)).toMatchObject(aProblem(403));
  });

  it('ouvre la liste à un admin promu par le script', async () => {
    const admin = await openAdminSession(scene);

    const res = await admin.request('/api/admin/accounts');

    expect(res.status).toBe(200);
  });

  it('prend en compte une rétrogradation dès la requête suivante', async () => {
    const admin = await openAdminSession(scene);
    expect((await admin.request('/api/admin/accounts')).status).toBe(200);

    await assignRole(scene.db, { email: admin.email, role: 'user' });

    expect(await problemOf(await admin.request('/api/admin/accounts'))).toMatchObject(
      aProblem(403),
    );
  });
});

describe('Endpoints admin de Better Auth fermés', () => {
  let scene: AdminScene;
  let admin: TestSession;
  let target: TestSession;

  beforeAll(async () => {
    scene = await adminScene();
    admin = await openAdminSession(scene, anAdminUser());
    target = await openSession(scene, aTestUser({ name: 'Bob', email: 'bob@famille.example' }));
  });

  afterAll(async () => {
    await scene.dispose();
  });

  it.each(
    BETTER_AUTH_ADMIN_PATHS.flatMap((path) => [['GET', path] as const, ['POST', path] as const]),
  )('répond 404 problem+json à %s /api/auth%s, même pour un admin', async (method, path) => {
    const init: RequestInit =
      method === 'GET'
        ? { method }
        : jsonRequest(method, {
            userId: target.userId,
            role: 'admin',
            banReason: 'Essai',
            newPassword: 'mot-de-passe-impose',
          });

    const res = await admin.request(`/api/auth${path}?userId=${target.userId}`, init);

    expect(await problemOf(res)).toMatchObject(aProblem(404));
    expect(await roleOf(scene.db, target.email)).toBe('user');
  });
});
