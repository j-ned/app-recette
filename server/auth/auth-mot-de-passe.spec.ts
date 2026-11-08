import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';
import { CookieJar } from '../testing/cookies.js';
import {
  ana,
  type AuthApp,
  buildAuthApp,
  changePassword,
  type DatabaseHarness,
  harnesses,
  NEW_PASSWORD,
  openSessionByMagicLink,
  postJson,
  sessionCookie,
  sessionEmail,
  signIn,
  signUpAndVerify,
  tokenField,
} from '../testing/auth-spec-harness.js';

const definePassword = (authApp: AuthApp, jar: CookieJar, body: unknown) =>
  postJson(authApp.app, '/api/me/password', body, {
    cookie: jar.header(),
    origin: authApp.origin,
  });

describe.each(Object.entries(harnesses))(
  'Changement de mot de passe — %s',
  (_name, makeHarness) => {
    let harness: DatabaseHarness;
    let authApp: AuthApp;
    let jar: CookieJar;

    beforeEach(async () => {
      harness = await makeHarness();
      authApp = buildAuthApp(harness.database);
      jar = await signUpAndVerify(authApp);
    });

    afterEach(async () => {
      await harness.dispose();
    });

    it('remplace le mot de passe : l’ancien est refusé à la connexion, le nouveau accepté', async () => {
      const res = await changePassword(authApp, jar, {
        currentPassword: ana.password,
        newPassword: NEW_PASSWORD,
        revokeOtherSessions: false,
      });

      expect(res.status).toBe(200);
      expect((await signIn(authApp.app, ana.password)).status).toBe(401);
      const renewed = await signIn(authApp.app, NEW_PASSWORD);
      expect(renewed.status).toBe(200);
      expect(sessionCookie(renewed)?.value).toMatch(/\S/);
    });

    it('refuse 400 INVALID_PASSWORD un mot de passe actuel erroné, mot de passe inchangé', async () => {
      const res = await changePassword(authApp, jar, {
        currentPassword: 'pas-le-bon-mot-de-passe',
        newPassword: NEW_PASSWORD,
      });

      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: 'INVALID_PASSWORD' });
      expect((await signIn(authApp.app, ana.password)).status).toBe(200);
      expect((await signIn(authApp.app, NEW_PASSWORD)).status).toBe(401);
    });

    it('refuse 400 PASSWORD_TOO_SHORT un nouveau mot de passe de 11 caractères, mot de passe inchangé', async () => {
      const res = await changePassword(authApp, jar, {
        currentPassword: ana.password,
        newPassword: 'pistou-1234',
      });

      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: 'PASSWORD_TOO_SHORT' });
      expect((await signIn(authApp.app, ana.password)).status).toBe(200);
      expect((await signIn(authApp.app, 'pistou-1234')).status).toBe(401);
    });

    it('déconnecte les autres appareils sur demande, garde la session courante, sans jeton dans la réponse', async () => {
      const otherDevice = new CookieJar();
      otherDevice.store(await signIn(authApp.app, ana.password));
      assert(otherDevice.header() !== '', 'aucune seconde session ouverte');

      const res = await changePassword(authApp, jar, {
        currentPassword: ana.password,
        newPassword: NEW_PASSWORD,
        revokeOtherSessions: true,
      });
      jar.store(res);

      expect(res.status).toBe(200);
      expect(tokenField(await res.json())).toBeNull();
      expect(await sessionEmail(authApp.app, jar.header())).toBe(ana.email);
      expect(await sessionEmail(authApp.app, otherDevice.header())).toBeUndefined();
    });
  },
);

describe.each(Object.entries(harnesses))(
  'Définition du mot de passe d’un compte ouvert par lien magique — %s',
  (_name, makeHarness) => {
    let harness: DatabaseHarness;
    let authApp: AuthApp;

    beforeEach(async () => {
      harness = await makeHarness();
      authApp = buildAuthApp(harness.database);
    });

    afterEach(async () => {
      vi.useRealTimers();
      await harness.dispose();
    });

    it('définit le mot de passe sur une session fraîche : 204, puis connexion par email et mot de passe', async () => {
      const jar = await openSessionByMagicLink(authApp);

      const res = await definePassword(authApp, jar, { newPassword: NEW_PASSWORD });

      expect(res.status).toBe(204);
      expect(await res.text()).toBe('');
      const signedIn = await signIn(authApp.app, NEW_PASSWORD);
      expect(signedIn.status).toBe(200);
      expect(sessionCookie(signedIn)?.value).toMatch(/\S/);
    });

    it('accepte encore une session ouverte il y a 9 min 59 s', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const openedAt = Date.UTC(2026, 10, 8, 12, 0, 0);
      vi.setSystemTime(openedAt);
      const jar = await openSessionByMagicLink(authApp);
      vi.setSystemTime(openedAt + 9 * 60_000 + 59_000);

      const res = await definePassword(authApp, jar, { newPassword: NEW_PASSWORD });

      expect(res.status).toBe(204);
      expect((await signIn(authApp.app, NEW_PASSWORD)).status).toBe(200);
    });

    it('refuse 403 REAUTH_REQUIRED une session ouverte il y a 10 min exactement', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const openedAt = Date.UTC(2026, 10, 8, 12, 0, 0);
      vi.setSystemTime(openedAt);
      const jar = await openSessionByMagicLink(authApp);
      vi.setSystemTime(openedAt + 10 * 60_000);

      const res = await definePassword(authApp, jar, { newPassword: NEW_PASSWORD });

      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ status: 403, code: 'REAUTH_REQUIRED' });
      expect((await signIn(authApp.app, NEW_PASSWORD)).status).toBe(401);
    });

    it('refuse 403 REAUTH_REQUIRED une session ouverte il y a 10 min 1 s, sans définir de mot de passe', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const openedAt = Date.UTC(2026, 10, 8, 12, 0, 0);
      vi.setSystemTime(openedAt);
      const jar = await openSessionByMagicLink(authApp);
      vi.setSystemTime(openedAt + 10 * 60_000 + 1_000);

      const res = await definePassword(authApp, jar, { newPassword: NEW_PASSWORD });

      expect(res.status).toBe(403);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
      expect(await res.json()).toMatchObject({ status: 403, code: 'REAUTH_REQUIRED' });
      expect((await signIn(authApp.app, NEW_PASSWORD)).status).toBe(401);
    });

    it('refuse 400 PASSWORD_ALREADY_SET à un compte qui a déjà un mot de passe, sans le remplacer', async () => {
      const jar = await signUpAndVerify(authApp);

      const res = await definePassword(authApp, jar, { newPassword: NEW_PASSWORD });

      expect(res.status).toBe(400);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
      expect(await res.json()).toMatchObject({ status: 400, code: 'PASSWORD_ALREADY_SET' });
      expect((await signIn(authApp.app, ana.password)).status).toBe(200);
      expect((await signIn(authApp.app, NEW_PASSWORD)).status).toBe(401);
    });
  },
);
