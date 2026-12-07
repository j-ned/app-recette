import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { adminScene, anAdminUser, promoteToAdmin, type AdminScene } from '../testing/admin.js';
import { receivedProblem } from '../testing/groups.js';
import { enableTwoFactorIn, openSession } from '../testing/session.js';

const ADMIN = anAdminUser();

describe('Un compte admin n’administre qu’avec la double authentification', () => {
  let scene: AdminScene;

  beforeEach(async () => {
    scene = await adminScene();
  });

  afterEach(async () => {
    await scene.dispose();
  });

  it('refuse 403 ADMIN_TWO_FACTOR_REQUIRED à un admin sans 2FA, sur l’administration et la modération', async () => {
    const admin = await openSession(scene, ADMIN);
    await promoteToAdmin(scene.db, ADMIN.email);

    const accounts = await admin.request('/api/admin/accounts');
    const moderation = await admin.request('/api/admin/recipes/inconnue/hidden', { method: 'PUT' });

    const refusal = { status: 403, body: { code: 'ADMIN_TWO_FACTOR_REQUIRED' } };
    expect(await receivedProblem(accounts)).toMatchObject(refusal);
    expect(await receivedProblem(moderation)).toMatchObject(refusal);
  });

  it('ouvre l’administration dès que l’admin a activé la 2FA', async () => {
    const withoutSecondFactor = await openSession(scene, ADMIN);
    await promoteToAdmin(scene.db, ADMIN.email);

    const admin = await enableTwoFactorIn(scene, ADMIN, withoutSecondFactor);

    expect((await admin.request('/api/admin/accounts')).status).toBe(200);
  });

  it('garde le refus ordinaire, sans ce code, pour un compte user', async () => {
    const member = await openSession(scene);

    const problem = await receivedProblem(await member.request('/api/admin/accounts'));

    expect(problem.status).toBe(403);
    expect(problem.body).not.toHaveProperty('code');
  });
});
