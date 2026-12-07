import type { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDrizzleRateLimiter } from '../db/drizzle-rate-limiter.js';
import * as schema from '../db/schema.js';
import { GOOGLE } from '../testing/google.js';
import { browserRequest, openSession, type TestSession } from '../testing/session.js';
import { buildTestApp } from '../testing/test-app.js';
import { migratedPglite } from '../testing/pglite.js';

const fixedClock = { now: () => Date.UTC(2026, 10, 6, 12, 0, 30) };

const ATTACKER_IP = '203.0.113.7';
const OTHER_IP = '198.51.100.9';

type TestApp = ReturnType<typeof buildTestApp>['app'];

const postFrom = (app: TestApp, path: string, ip: string, body: unknown) =>
  app.request(
    path,
    browserRequest({
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
      body: JSON.stringify(body),
    }),
  );

const signInFrom = (app: TestApp, ip: string) =>
  postFrom(app, '/api/auth/sign-in/email', ip, {
    email: 'inconnu@famille.example',
    password: 'mauvais-mot-de-passe',
  });

const signUpFrom = (app: TestApp, ip: string, n: number) =>
  postFrom(app, '/api/auth/sign-up/email', ip, {
    name: `Membre ${String(n)}`,
    email: `membre-${String(n)}@famille.example`,
    password: 'correct-horse-battery',
    callbackURL: '/',
  });

const sendVerificationFrom = (app: TestApp, ip: string) =>
  postFrom(app, '/api/auth/send-verification-email', ip, {
    email: 'inconnu@famille.example',
    callbackURL: '/',
  });

async function statusesOf(
  requests: readonly (() => Response | Promise<Response>)[],
): Promise<number[]> {
  const statuses: number[] = [];
  for (const request of requests) statuses.push((await request()).status);
  return statuses;
}

async function expectRateLimited(res: Response): Promise<void> {
  expect(res.status).toBe(429);
  expect(res.headers.get('retry-after')).toBe('30');
  expect(res.headers.get('content-type')).toContain('application/problem+json');
  expect(await res.json()).toMatchObject({ type: 'about:blank', status: 429 });
}

const times = (n: number) => Array.from({ length: n }, (_, i) => i);

const ipNumber = (n: number) => `192.0.2.${String(n + 1)}`;

const magicLinkFrom = (app: TestApp, ip: string, email: string) =>
  postFrom(app, '/api/auth/sign-in/magic-link', ip, { email, callbackURL: '/' });

const passwordResetRequestFrom = (app: TestApp, ip: string, email: string) =>
  postFrom(app, '/api/auth/request-password-reset', ip, {
    email,
    redirectTo: '/reinitialiser-mot-de-passe',
  });

const resetPasswordFrom = (app: TestApp, ip: string) =>
  postFrom(app, '/api/auth/reset-password', ip, {
    token: 'jeton-invente',
    newPassword: 'nouveau-mot-de-passe-solide',
  });

const memberEmail = (n: number) => `membre-${String(n)}@famille.example`;

const googleSignInFrom = (app: TestApp, ip: string) =>
  postFrom(app, '/api/auth/sign-in/social', ip, { provider: 'google', callbackURL: '/' });

const jsonFrom = (ip: string, body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
  body: JSON.stringify(body),
});

const changePasswordFrom = (session: TestSession, ip: string) =>
  session.request(
    '/api/auth/change-password',
    jsonFrom(ip, {
      currentPassword: 'pas-le-bon-mot-de-passe',
      newPassword: 'nouveau-mot-de-passe-solide',
    }),
  );

const definePasswordFrom = (session: TestSession, ip: string) =>
  session.request('/api/me/password', jsonFrom(ip, { newPassword: 'nouveau-mot-de-passe-solide' }));

const revokeSessionFrom = (session: TestSession, ip: string) =>
  session.request('/api/me/sessions/session-inconnue', {
    method: 'DELETE',
    headers: { 'x-forwarded-for': ip },
  });

const revokeOtherSessionsFrom = (session: TestSession, ip: string) =>
  session.request('/api/auth/revoke-other-sessions', jsonFrom(ip, {}));

const revokeByTokenFrom = (session: TestSession, ip: string) =>
  session.request('/api/auth/revoke-session', jsonFrom(ip, { token: 'jeton-inconnu' }));

const revokeAllSessionsFrom = (session: TestSession, ip: string) =>
  session.request('/api/auth/revoke-sessions', jsonFrom(ip, {}));

const linkGoogleFrom = (session: TestSession, ip: string) =>
  session.request(
    '/api/auth/link-social',
    jsonFrom(ip, { provider: 'google', callbackURL: '/compte/securite', disableRedirect: true }),
  );

const unlinkFrom = (session: TestSession, ip: string) =>
  session.request('/api/auth/unlink-account', jsonFrom(ip, { accountId: 'account-inconnu' }));

const changeEmailFrom = (session: TestSession, ip: string, newEmail: string) =>
  session.request(
    '/api/auth/change-email',
    jsonFrom(ip, { newEmail, callbackURL: '/compte/securite' }),
  );

const verifySecondFactorFrom = (app: TestApp, ip: string, path = '/two-factor/verify-totp') =>
  postFrom(app, `/api/auth${path}`, ip, { code: '000000' });

const PASSWORD_CHECKED_TWO_FACTOR_PATHS = [
  '/two-factor/enable',
  '/two-factor/disable',
  '/two-factor/generate-backup-codes',
  '/two-factor/get-totp-uri',
];

const twoFactorCommandFrom = (session: TestSession, path: string, ip: string) =>
  session.request(`/api/auth${path}`, jsonFrom(ip, { password: 'pas-le-bon-mot-de-passe' }));

const deleteAccountFrom = (session: TestSession, ip: string) =>
  session.request('/api/auth/delete-user', jsonFrom(ip, { password: 'pas-le-bon-mot-de-passe' }));

describe('Limitation de débit des routes d’authentification', () => {
  it('répond 429 avec Retry-After à la 11ᵉ connexion par mot de passe de la minute pour une IP', async () => {
    const { app } = buildTestApp({ clock: fixedClock });

    const allowed = await statusesOf(times(10).map(() => () => signInFrom(app, ATTACKER_IP)));
    const blocked = await signInFrom(app, ATTACKER_IP);
    const otherIp = await signInFrom(app, OTHER_IP);

    expect(allowed).toEqual(times(10).map(() => 401));
    await expectRateLimited(blocked);
    expect(otherIp.status).toBe(401);
  });

  it('répond 429 à la 11ᵉ inscription de la minute pour une IP', async () => {
    const { app } = buildTestApp({ clock: fixedClock });

    const allowed = await statusesOf(times(10).map((n) => () => signUpFrom(app, ATTACKER_IP, n)));
    const blocked = await signUpFrom(app, ATTACKER_IP, 10);
    const otherIp = await signUpFrom(app, OTHER_IP, 11);

    expect(allowed).toEqual(times(10).map(() => 200));
    await expectRateLimited(blocked);
    expect(otherIp.status).toBe(200);
  });

  it('partage un seul budget de 10 par minute entre connexion et inscription', async () => {
    const { app } = buildTestApp({ clock: fixedClock });

    const signIns = await statusesOf(times(5).map(() => () => signInFrom(app, ATTACKER_IP)));
    const signUps = await statusesOf(times(5).map((n) => () => signUpFrom(app, ATTACKER_IP, n)));
    const blocked = await signInFrom(app, ATTACKER_IP);

    expect([...signIns, ...signUps]).toEqual([
      ...times(5).map(() => 401),
      ...times(5).map(() => 200),
    ]);
    await expectRateLimited(blocked);
  });

  it('répond 429 au 6ᵉ renvoi d’email de vérification de la minute pour une IP', async () => {
    const { app } = buildTestApp({ clock: fixedClock });

    const allowed = await statusesOf(
      times(5).map(() => () => sendVerificationFrom(app, ATTACKER_IP)),
    );
    const blocked = await sendVerificationFrom(app, ATTACKER_IP);
    const otherIp = await sendVerificationFrom(app, OTHER_IP);

    expect(allowed).toEqual(times(5).map(() => 200));
    await expectRateLimited(blocked);
    expect(otherIp.status).toBe(200);
  });

  it('répond 429 à la 6ᵉ demande de lien magique de la minute pour une IP', async () => {
    const { app } = buildTestApp({ clock: fixedClock });

    const allowed = await statusesOf(
      times(5).map((n) => () => magicLinkFrom(app, ATTACKER_IP, memberEmail(n))),
    );
    const blocked = await magicLinkFrom(app, ATTACKER_IP, memberEmail(5));
    const otherIp = await magicLinkFrom(app, OTHER_IP, memberEmail(6));

    expect(allowed).toEqual(times(5).map(() => 200));
    await expectRateLimited(blocked);
    expect(otherIp.status).toBe(200);
  });

  it('répond 429 à la 6ᵉ demande de réinitialisation de mot de passe de la minute pour une IP', async () => {
    const { app } = buildTestApp({ clock: fixedClock });

    const allowed = await statusesOf(
      times(5).map((n) => () => passwordResetRequestFrom(app, ATTACKER_IP, memberEmail(n))),
    );
    const blocked = await passwordResetRequestFrom(app, ATTACKER_IP, memberEmail(5));
    const otherIp = await passwordResetRequestFrom(app, OTHER_IP, memberEmail(6));

    expect(allowed).toEqual(times(5).map(() => 200));
    await expectRateLimited(blocked);
    expect(otherIp.status).toBe(200);
  });

  it('partage un seul budget de 5 par minute entre les routes qui envoient un email', async () => {
    const { app } = buildTestApp({ clock: fixedClock });

    const sends = await statusesOf([
      () => magicLinkFrom(app, ATTACKER_IP, memberEmail(0)),
      () => magicLinkFrom(app, ATTACKER_IP, memberEmail(1)),
      () => passwordResetRequestFrom(app, ATTACKER_IP, memberEmail(2)),
      () => passwordResetRequestFrom(app, ATTACKER_IP, memberEmail(3)),
      () => sendVerificationFrom(app, ATTACKER_IP),
    ]);
    const blocked = await magicLinkFrom(app, ATTACKER_IP, memberEmail(4));

    expect(sends).toEqual(times(5).map(() => 200));
    await expectRateLimited(blocked);
  });

  it('répond 429 à la 11ᵉ réinitialisation de mot de passe de la minute pour une IP', async () => {
    const { app } = buildTestApp({ clock: fixedClock });

    const allowed = await statusesOf(
      times(10).map(() => () => resetPasswordFrom(app, ATTACKER_IP)),
    );
    const blocked = await resetPasswordFrom(app, ATTACKER_IP);
    const otherIp = await resetPasswordFrom(app, OTHER_IP);

    expect(allowed).toEqual(times(10).map(() => 400));
    await expectRateLimited(blocked);
    expect(otherIp.status).toBe(400);
  });

  it('compte la réinitialisation de mot de passe dans le budget de connexion', async () => {
    const { app } = buildTestApp({ clock: fixedClock });

    const signIns = await statusesOf(times(10).map(() => () => signInFrom(app, ATTACKER_IP)));
    const blocked = await resetPasswordFrom(app, ATTACKER_IP);

    expect(signIns).toEqual(times(10).map(() => 401));
    await expectRateLimited(blocked);
  });

  it('répond 429 à la 11ᵉ connexion Google de la minute pour une IP', async () => {
    const { app } = buildTestApp({ clock: fixedClock });

    const allowed = await statusesOf(times(10).map(() => () => googleSignInFrom(app, ATTACKER_IP)));
    const blocked = await googleSignInFrom(app, ATTACKER_IP);
    const otherIp = await googleSignInFrom(app, OTHER_IP);

    expect(allowed).toEqual(times(10).map(() => 404));
    await expectRateLimited(blocked);
    expect(otherIp.status).toBe(404);
  });

  it('compte la connexion Google dans le budget de connexion', async () => {
    const { app } = buildTestApp({ clock: fixedClock });

    const signIns = await statusesOf(times(10).map(() => () => signInFrom(app, ATTACKER_IP)));
    const blocked = await googleSignInFrom(app, ATTACKER_IP);

    expect(signIns).toEqual(times(10).map(() => 401));
    await expectRateLimited(blocked);
  });

  it('répond 429 à la 61ᵉ modification du nom de la minute pour une IP', async () => {
    const testApp = buildTestApp({ clock: fixedClock });
    const ana = await openSession(testApp);
    const renameFrom = (ip: string, n: number) =>
      ana.request('/api/auth/update-user', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
        body: JSON.stringify({ name: `Ana ${String(n)}` }),
      });

    const allowed = await statusesOf(times(60).map((n) => () => renameFrom(ATTACKER_IP, n)));
    const blocked = await renameFrom(ATTACKER_IP, 60);
    const otherIp = await renameFrom(OTHER_IP, 61);

    expect(allowed).toEqual(times(60).map(() => 200));
    await expectRateLimited(blocked);
    expect(otherIp.status).toBe(200);
  });

  it('répond 429 au 11ᵉ changement de mot de passe de la minute pour une IP', async () => {
    const testApp = buildTestApp({ clock: fixedClock });
    const ana = await openSession(testApp);

    const allowed = await statusesOf(
      times(10).map(() => () => changePasswordFrom(ana, ATTACKER_IP)),
    );
    const blocked = await changePasswordFrom(ana, ATTACKER_IP);
    const otherIp = await changePasswordFrom(ana, OTHER_IP);

    expect(allowed).toEqual(times(10).map(() => 400));
    await expectRateLimited(blocked);
    expect(otherIp.status).toBe(400);
  });

  it('compte le changement de mot de passe dans le budget de connexion', async () => {
    const testApp = buildTestApp({ clock: fixedClock });
    const ana = await openSession(testApp);

    const signIns = await statusesOf(
      times(10).map(() => () => signInFrom(testApp.app, ATTACKER_IP)),
    );
    const blocked = await changePasswordFrom(ana, ATTACKER_IP);

    expect(signIns).toEqual(times(10).map(() => 401));
    await expectRateLimited(blocked);
  });

  it('répond 429 à la 11ᵉ définition de mot de passe de la minute pour une IP', async () => {
    const testApp = buildTestApp({ clock: fixedClock });
    const ana = await openSession(testApp);

    const allowed = await statusesOf(
      times(10).map(() => () => definePasswordFrom(ana, ATTACKER_IP)),
    );
    const blocked = await definePasswordFrom(ana, ATTACKER_IP);
    const otherIp = await definePasswordFrom(ana, OTHER_IP);

    expect(allowed).toEqual(times(10).map(() => 400));
    await expectRateLimited(blocked);
    expect(otherIp.status).toBe(400);
  });

  it('compte la définition de mot de passe dans le budget de connexion', async () => {
    const testApp = buildTestApp({ clock: fixedClock });
    const ana = await openSession(testApp);

    const signIns = await statusesOf(
      times(10).map(() => () => signInFrom(testApp.app, ATTACKER_IP)),
    );
    const blocked = await definePasswordFrom(ana, ATTACKER_IP);

    expect(signIns).toEqual(times(10).map(() => 401));
    await expectRateLimited(blocked);
  });

  it('répond 429 à la 61ᵉ révocation d’un appareil de la minute pour une IP', async () => {
    const testApp = buildTestApp({ clock: fixedClock });
    const ana = await openSession(testApp);

    const allowed = await statusesOf(
      times(60).map(() => () => revokeSessionFrom(ana, ATTACKER_IP)),
    );
    const blocked = await revokeSessionFrom(ana, ATTACKER_IP);
    const otherIp = await revokeSessionFrom(ana, OTHER_IP);

    expect(allowed).toEqual(times(60).map(() => 404));
    await expectRateLimited(blocked);
    expect(otherIp.status).toBe(404);
  });

  it('répond 429 à la 61ᵉ déconnexion des autres appareils de la minute pour une IP', async () => {
    const testApp = buildTestApp({ clock: fixedClock });
    const ana = await openSession(testApp);

    const allowed = await statusesOf(
      times(60).map(() => () => revokeOtherSessionsFrom(ana, ATTACKER_IP)),
    );
    const blocked = await revokeOtherSessionsFrom(ana, ATTACKER_IP);
    const otherIp = await revokeOtherSessionsFrom(ana, OTHER_IP);

    expect(allowed).toEqual(times(60).map(() => 200));
    await expectRateLimited(blocked);
    expect(otherIp.status).toBe(200);
  });

  it('compte la révocation d’un appareil dans le budget d’écriture', async () => {
    const testApp = buildTestApp({ clock: fixedClock });
    const ana = await openSession(testApp);

    const others = await statusesOf(
      times(60).map(() => () => revokeOtherSessionsFrom(ana, ATTACKER_IP)),
    );
    const blocked = await revokeSessionFrom(ana, ATTACKER_IP);

    expect(others).toEqual(times(60).map(() => 200));
    await expectRateLimited(blocked);
  });

  it('répond 429 à la 61ᵉ révocation par jeton de la minute pour une IP', async () => {
    const testApp = buildTestApp({ clock: fixedClock });
    const ana = await openSession(testApp);

    const allowed = await statusesOf(
      times(60).map(() => () => revokeByTokenFrom(ana, ATTACKER_IP)),
    );
    const blocked = await revokeByTokenFrom(ana, ATTACKER_IP);
    const otherIp = await revokeByTokenFrom(ana, OTHER_IP);

    expect(allowed).toEqual(times(60).map(() => 200));
    await expectRateLimited(blocked);
    expect(otherIp.status).toBe(200);
  });

  it('compte la révocation par jeton dans le budget d’écriture des appareils', async () => {
    const testApp = buildTestApp({ clock: fixedClock });
    const ana = await openSession(testApp);

    const devices = await statusesOf(
      times(60).map(() => () => revokeSessionFrom(ana, ATTACKER_IP)),
    );
    const blocked = await revokeByTokenFrom(ana, ATTACKER_IP);

    expect(devices).toEqual(times(60).map(() => 404));
    await expectRateLimited(blocked);
  });

  it('compte la révocation de toutes les sessions dans le budget d’écriture des appareils, sans rien révoquer', async () => {
    const testApp = buildTestApp({ clock: fixedClock });
    const ana = await openSession(testApp);

    const devices = await statusesOf(
      times(60).map(() => () => revokeSessionFrom(ana, ATTACKER_IP)),
    );
    const blocked = await revokeAllSessionsFrom(ana, ATTACKER_IP);

    expect(devices).toEqual(times(60).map(() => 404));
    await expectRateLimited(blocked);
    expect((await ana.request('/api/me/sessions')).status).toBe(200);
  });

  it('répond 429 à la 11ᵉ demande de liaison Google de la minute pour une IP', async () => {
    const testApp = buildTestApp({ clock: fixedClock }, { google: GOOGLE });
    const ana = await openSession(testApp);

    const allowed = await statusesOf(times(10).map(() => () => linkGoogleFrom(ana, ATTACKER_IP)));
    const blocked = await linkGoogleFrom(ana, ATTACKER_IP);
    const otherIp = await linkGoogleFrom(ana, OTHER_IP);

    expect(allowed).toEqual(times(10).map(() => 200));
    await expectRateLimited(blocked);
    expect(otherIp.status).toBe(200);
  });

  it('compte la demande de liaison Google dans le budget de connexion', async () => {
    const testApp = buildTestApp({ clock: fixedClock }, { google: GOOGLE });
    const ana = await openSession(testApp);

    const signIns = await statusesOf(
      times(10).map(() => () => signInFrom(testApp.app, ATTACKER_IP)),
    );
    const blocked = await linkGoogleFrom(ana, ATTACKER_IP);

    expect(signIns).toEqual(times(10).map(() => 401));
    await expectRateLimited(blocked);
  });

  it('répond 429 à la 11ᵉ déliaison de la minute pour une IP', async () => {
    const testApp = buildTestApp({ clock: fixedClock });
    const ana = await openSession(testApp);

    const allowed = await statusesOf(times(10).map(() => () => unlinkFrom(ana, ATTACKER_IP)));
    const blocked = await unlinkFrom(ana, ATTACKER_IP);
    const otherIp = await unlinkFrom(ana, OTHER_IP);

    expect(allowed).toEqual(times(10).map(() => 400));
    await expectRateLimited(blocked);
    expect(otherIp.status).toBe(400);
  });

  it('compte la déliaison dans le budget de connexion', async () => {
    const testApp = buildTestApp({ clock: fixedClock });
    const ana = await openSession(testApp);

    const signIns = await statusesOf(
      times(10).map(() => () => signInFrom(testApp.app, ATTACKER_IP)),
    );
    const blocked = await unlinkFrom(ana, ATTACKER_IP);

    expect(signIns).toEqual(times(10).map(() => 401));
    await expectRateLimited(blocked);
  });

  it('répond 429 à la 6ᵉ demande de changement d’adresse email de la minute pour une IP', async () => {
    const testApp = buildTestApp({ clock: fixedClock });
    const ana = await openSession(testApp);

    const allowed = await statusesOf(
      times(5).map((n) => () => changeEmailFrom(ana, ATTACKER_IP, memberEmail(n))),
    );
    const blocked = await changeEmailFrom(ana, ATTACKER_IP, memberEmail(5));
    const otherIp = await changeEmailFrom(ana, OTHER_IP, memberEmail(6));

    expect(allowed).toEqual(times(5).map(() => 200));
    await expectRateLimited(blocked);
    expect(otherIp.status).toBe(200);
  });

  it('compte la demande de changement d’adresse email dans le budget des routes qui envoient un email', async () => {
    const testApp = buildTestApp({ clock: fixedClock });
    const ana = await openSession(testApp);

    const sends = await statusesOf(
      times(5).map((n) => () => magicLinkFrom(testApp.app, ATTACKER_IP, memberEmail(n))),
    );
    const blocked = await changeEmailFrom(ana, ATTACKER_IP, memberEmail(5));

    expect(sends).toEqual(times(5).map(() => 200));
    await expectRateLimited(blocked);
  });

  it.each(['/two-factor/verify-totp', '/two-factor/verify-backup-code'])(
    'répond 429 à la 11ᵉ vérification de second facteur de la minute pour une IP (%s)',
    async (path) => {
      const { app } = buildTestApp({ clock: fixedClock });

      const allowed = await statusesOf(
        times(10).map(() => () => verifySecondFactorFrom(app, ATTACKER_IP, path)),
      );
      const blocked = await verifySecondFactorFrom(app, ATTACKER_IP, path);
      const otherIp = await verifySecondFactorFrom(app, OTHER_IP, path);

      expect(allowed).toEqual(times(10).map(() => 401));
      await expectRateLimited(blocked);
      expect(otherIp.status).toBe(401);
    },
  );

  it.each(['/two-factor/verify-backup-code', '/two-factor/verify-otp', '/two-factor/send-otp'])(
    'compte %s dans le budget du second facteur',
    async (path) => {
      const { app } = buildTestApp({ clock: fixedClock });

      const totps = await statusesOf(
        times(10).map(() => () => verifySecondFactorFrom(app, ATTACKER_IP)),
      );
      const blocked = await verifySecondFactorFrom(app, ATTACKER_IP, path);

      expect(totps).toEqual(times(10).map(() => 401));
      await expectRateLimited(blocked);
    },
  );

  it.each(PASSWORD_CHECKED_TWO_FACTOR_PATHS)(
    'répond 429 au 11ᵉ essai de mot de passe de la minute pour une IP sur %s',
    async (path) => {
      const testApp = buildTestApp({ clock: fixedClock });
      const ana = await openSession(testApp);

      const allowed = await statusesOf(
        times(10).map(() => () => twoFactorCommandFrom(ana, path, ATTACKER_IP)),
      );
      const blocked = await twoFactorCommandFrom(ana, path, ATTACKER_IP);
      const otherIp = await twoFactorCommandFrom(ana, path, OTHER_IP);

      expect(allowed).toEqual(times(10).map(() => 400));
      await expectRateLimited(blocked);
      expect(otherIp.status).toBe(400);
    },
  );

  it.each(PASSWORD_CHECKED_TWO_FACTOR_PATHS)(
    'compte %s dans le budget de connexion',
    async (path) => {
      const testApp = buildTestApp({ clock: fixedClock });
      const ana = await openSession(testApp);

      const signIns = await statusesOf(
        times(10).map(() => () => signInFrom(testApp.app, ATTACKER_IP)),
      );
      const blocked = await twoFactorCommandFrom(ana, path, ATTACKER_IP);

      expect(signIns).toEqual(times(10).map(() => 401));
      await expectRateLimited(blocked);
    },
  );

  it('répond 429 à la 11ᵉ suppression de compte de la minute pour une IP', async () => {
    const testApp = buildTestApp({ clock: fixedClock });
    const ana = await openSession(testApp);

    const allowed = await statusesOf(
      times(10).map(() => () => deleteAccountFrom(ana, ATTACKER_IP)),
    );
    const blocked = await deleteAccountFrom(ana, ATTACKER_IP);
    const otherIp = await deleteAccountFrom(ana, OTHER_IP);

    expect(allowed).toEqual(times(10).map(() => 400));
    await expectRateLimited(blocked);
    expect(otherIp.status).toBe(400);
  });

  it('compte la suppression de compte dans le budget de connexion', async () => {
    const testApp = buildTestApp({ clock: fixedClock });
    const ana = await openSession(testApp);

    const signIns = await statusesOf(
      times(10).map(() => () => signInFrom(testApp.app, ATTACKER_IP)),
    );
    const blocked = await deleteAccountFrom(ana, ATTACKER_IP);

    expect(signIns).toEqual(times(10).map(() => 401));
    await expectRateLimited(blocked);
  });

  it('ne compte pas les vérifications de second facteur dans le budget de connexion', async () => {
    const { app } = buildTestApp({ clock: fixedClock });

    const signIns = await statusesOf(times(10).map(() => () => signInFrom(app, ATTACKER_IP)));
    const verification = await verifySecondFactorFrom(app, ATTACKER_IP);

    expect(signIns).toEqual(times(10).map(() => 401));
    expect(verification.status).toBe(401);
  });

  it('ne limite jamais la lecture de session, même budget de connexion épuisé', async () => {
    const { app } = buildTestApp({ clock: fixedClock });
    await statusesOf(times(11).map(() => () => signInFrom(app, ATTACKER_IP)));

    const statuses = await statusesOf(
      times(30).map(
        () => () =>
          app.request('/api/auth/get-session', { headers: { 'x-forwarded-for': ATTACKER_IP } }),
      ),
    );

    expect(statuses).toEqual(times(30).map(() => 200));
  });
});

const UNUSED_BETTER_AUTH_PATHS = [
  '/verify-password',
  '/account-info',
  '/get-access-token',
  '/refresh-token',
  '/update-session',
  '/delete-user/callback',
  '/ok',
  '/chemin-ajoute-par-une-montee-de-version',
];

describe('Endpoints Better Auth que l’application n’utilise pas', () => {
  it.each(UNUSED_BETTER_AUTH_PATHS)('ferme %s, session ouverte ou non', async (path) => {
    const testApp = buildTestApp({ clock: fixedClock });
    const session = await openSession(testApp);

    const responses = [
      await session.request(`/api/auth${path}`, jsonFrom(OTHER_IP, { password: 'peu-importe' })),
      await session.request(`/api/auth${path}`),
      await testApp.app.request(`/api/auth${path}`),
    ];

    for (const res of responses) {
      expect(res.status).toBe(404);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
    }
  });

  it('ne laisse pas tester un mot de passe hors du budget de connexion', async () => {
    const testApp = buildTestApp({ clock: fixedClock });
    const session = await openSession(testApp);

    const statuses = await statusesOf(
      times(12).map(
        () => () =>
          session.request(
            '/api/auth/verify-password',
            jsonFrom(ATTACKER_IP, { password: 'pas-le-bon-mot-de-passe' }),
          ),
      ),
    );

    expect(statuses).toEqual(times(12).map(() => 404));
  });
});

const VICTIM = 'victime@famille.example';

/** Ce qu’un attaquant observe d’une réponse : statut, type et corps bruts. */
async function observed(
  res: Response,
): Promise<{ status: number; type: string | null; body: string }> {
  return { status: res.status, type: res.headers.get('content-type'), body: await res.text() };
}

describe('Limite d’envois d’emails par adresse cible', () => {
  it('n’envoie pas de 4ᵉ lien magique dans l’heure à une adresse pour un même demandeur, et répond pareil', async () => {
    const { app, emails } = buildTestApp({ clock: fixedClock });

    const responses = [];
    for (let attempt = 0; attempt < 4; attempt++)
      responses.push(await observed(await magicLinkFrom(app, ATTACKER_IP, VICTIM)));

    expect(emails.sent.map((email) => email.to)).toEqual([VICTIM, VICTIM, VICTIM]);
    expect(responses[3]).toEqual(responses[0]);
    expect(responses[0]).toMatchObject({ status: 200, body: '{"status":true}' });
  });

  it('envoie encore son lien à la victime quand un tiers a épuisé son propre budget pour cette adresse', async () => {
    const { app, emails } = buildTestApp({ clock: fixedClock });
    for (let attempt = 0; attempt < 5; attempt++) await magicLinkFrom(app, ATTACKER_IP, VICTIM);
    const sentToAttackerRequests = emails.sent.length;

    await magicLinkFrom(app, OTHER_IP, VICTIM);

    expect(sentToAttackerRequests).toBe(3);
    expect(emails.sent).toHaveLength(4);
  });

  it('n’envoie pas plus de 10 emails par heure à une adresse, quel que soit le nombre de demandeurs, et répond pareil', async () => {
    const { app, emails } = buildTestApp({ clock: fixedClock });

    const responses = [];
    for (const n of times(12))
      responses.push(await observed(await magicLinkFrom(app, ipNumber(n), VICTIM)));

    expect(emails.sent).toHaveLength(10);
    expect(responses[11]).toEqual(responses[0]);
  });

  it('partage le budget de l’adresse entre vérification, réinitialisation et lien magique', async () => {
    const { app, emails } = buildTestApp({ clock: fixedClock });
    await postFrom(app, '/api/auth/sign-up/email', ATTACKER_IP, {
      name: 'Victime',
      email: VICTIM,
      password: 'correct-horse-battery',
      callbackURL: '/',
    });
    await passwordResetRequestFrom(app, ATTACKER_IP, VICTIM);
    await magicLinkFrom(app, ATTACKER_IP, VICTIM);

    const fourth = await postFrom(app, '/api/auth/send-verification-email', ATTACKER_IP, {
      email: VICTIM,
      callbackURL: '/',
    });

    expect(emails.sent).toHaveLength(3);
    expect(await observed(fourth)).toMatchObject({ status: 200, body: '{"status":true}' });
  });

  it('compte une adresse écrite avec une autre casse dans le même budget', async () => {
    const { app, emails } = buildTestApp({ clock: fixedClock });
    const spellings = [
      'victime@famille.example',
      'Victime@Famille.example',
      'VICTIME@FAMILLE.EXAMPLE',
      'victime@FAMILLE.example',
    ];

    for (const spelling of spellings) await magicLinkFrom(app, ATTACKER_IP, spelling);

    expect(emails.sent).toHaveLength(3);
  });

  it('n’envoie pas de 4ᵉ confirmation de changement d’adresse dans l’heure à l’ancienne adresse, et répond pareil', async () => {
    let now = Date.UTC(2026, 10, 6, 12, 0, 30);
    const testApp = buildTestApp({ clock: { now: () => now } });
    const ana = await openSession(testApp);
    now += 60 * 60_000;
    const before = testApp.emails.sent.length;

    const responses = [];
    for (const n of times(4))
      responses.push(await observed(await changeEmailFrom(ana, ATTACKER_IP, memberEmail(n))));

    expect(testApp.emails.sent.slice(before).map((email) => email.to)).toEqual([
      ana.email,
      ana.email,
      ana.email,
    ]);
    expect(responses[3]).toEqual(responses[0]);
    expect(responses[0]).toMatchObject({ status: 200, body: '{"status":true}' });
  });

  it('rouvre le budget de l’adresse à l’heure suivante, pas avant', async () => {
    let now = Date.UTC(2026, 10, 6, 12, 0, 30);
    const { app, emails } = buildTestApp({ clock: { now: () => now } });
    for (let attempt = 0; attempt < 3; attempt++) await magicLinkFrom(app, ATTACKER_IP, VICTIM);

    now += 59 * 60_000;
    await magicLinkFrom(app, ATTACKER_IP, VICTIM);
    const sentBeforeTheHour = emails.sent.length;
    now += 60_000;
    await magicLinkFrom(app, ATTACKER_IP, VICTIM);

    expect(sentBeforeTheHour).toBe(3);
    expect(emails.sent).toHaveLength(4);
  });
});

describe('Limite d’envois par adresse — compteur Postgres', () => {
  let client: PGlite;
  let db: ReturnType<typeof drizzle<typeof schema>>;

  beforeEach(async () => {
    client = await migratedPglite();
    db = drizzle({ client, schema });
  });

  afterEach(async () => {
    await client.close();
  });

  it('compte l’adresse normalisée, seule et par demandeur, sous des empreintes, jamais en clair', async () => {
    const { app } = buildTestApp({ clock: fixedClock, rateLimiter: createDrizzleRateLimiter(db) });
    await magicLinkFrom(app, ATTACKER_IP, 'Victime@Famille.example');
    await magicLinkFrom(app, ATTACKER_IP, 'victime@famille.example');

    const rows = await db.select().from(schema.rateLimits);

    const budgetRows = rows.filter((row) => row.key !== `auth-email:${ATTACKER_IP}`);
    expect(budgetRows.map((row) => row.key.replace(/:[0-9a-f]{64}$/, '')).sort()).toEqual([
      'auth-email',
      'auth-email-from',
    ]);
    expect(budgetRows.map((row) => row.count)).toEqual([2, 2]);
    const budgetKeys = JSON.stringify(budgetRows.map((row) => row.key));
    expect(budgetKeys.toLowerCase()).not.toContain('victime');
    expect(budgetKeys).not.toContain(ATTACKER_IP);
  });
});
