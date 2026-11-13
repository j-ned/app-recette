import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Clock } from '../rate-limit.js';
import { adminScene, openAdminSession, type AdminScene } from '../testing/admin.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { aTestUser, browserRequest, openSession, type TestSession } from '../testing/session.js';

const MODERATION_ROUTES = [
  { method: 'PUT', path: '/api/admin/recipes/recette-1/hidden' },
  { method: 'DELETE', path: '/api/admin/recipes/recette-1/hidden' },
  { method: 'PUT', path: '/api/admin/comments/commentaire-1/hidden' },
  { method: 'DELETE', path: '/api/admin/comments/commentaire-1/hidden' },
  { method: 'DELETE', path: '/api/admin/recipes/recette-1' },
  { method: 'DELETE', path: '/api/admin/comments/commentaire-1' },
  { method: 'PUT', path: '/api/admin/recipes/recette-1' },
  { method: 'GET', path: '/api/admin/hidden' },
] as const;

const ADMIN_REQUESTS_PER_MINUTE = 60;
const frozenClock: Clock = { now: () => Date.UTC(2026, 10, 13, 12, 0, 0) };

const requestOf = (method: string, headers: Record<string, string> = {}): RequestInit =>
  method === 'PUT'
    ? {
        method,
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(aCreateRecipeInput()),
      }
    : { method, headers };

async function problemOf(res: Response) {
  const body: unknown = await res.json();
  return {
    status: res.status,
    problemJson: res.headers.get('content-type')?.includes('application/problem+json') ?? false,
    body,
  };
}

const aProblem = (status: number) => ({ status, problemJson: true, body: { status } });

describe('Accès aux routes de modération', () => {
  let scene: AdminScene;
  let admin: TestSession;
  let ana: TestSession;

  beforeAll(async () => {
    scene = await adminScene(frozenClock);
    admin = await openAdminSession(scene);
    ana = await openSession(scene, aTestUser({ name: 'Ana', email: 'ana@famille.example' }));
  });

  afterAll(async () => {
    await scene.dispose();
  });

  it.each(MODERATION_ROUTES)('refuse 401 $method $path sans session', async ({ method, path }) => {
    const res = await scene.app.request(path, browserRequest(requestOf(method)));

    expect(await problemOf(res)).toMatchObject(aProblem(401));
  });

  it.each(MODERATION_ROUTES)(
    'refuse 403 $method $path à un compte user',
    async ({ method, path }) => {
      const res = await ana.request(path, requestOf(method));

      expect(await problemOf(res)).toMatchObject(aProblem(403));
    },
  );

  it.each(
    MODERATION_ROUTES.map((route, index) => ({ ...route, ip: `203.0.113.${String(index + 1)}` })),
  )(
    'répond 429 à $method $path au-delà de 60 requêtes admin par minute et par IP',
    async ({ method, path, ip }) => {
      const fromIp = { 'x-forwarded-for': ip };
      for (let request = 0; request < ADMIN_REQUESTS_PER_MINUTE; request += 1) {
        await scene.app.request('/api/admin/accounts', { headers: fromIp });
      }

      const res = await admin.request(path, requestOf(method, fromIp));

      expect(res.status).toBe(429);
      expect(res.headers.get('retry-after')).not.toBeNull();
    },
  );
});
