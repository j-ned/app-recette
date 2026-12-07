import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { CookieJar } from '../testing/cookies.js';
import {
  ana,
  type AuthApp,
  buildAuthApp,
  type DatabaseHarness,
  enableTwoFactor,
  fromBrowser,
  harnesses,
  linkSentTo,
  magicLinkOf,
  NEW_PASSWORD,
  openLink,
  openLinkIn,
  openSessionByMagicLink,
  postJson,
  requestMagicLink,
  SECURITY_PAGE,
  sessionEmail,
  signIn,
  signInWithPassword,
  signUpAndVerify,
  verifySecondFactor,
} from '../testing/auth-spec-harness.js';
import { totpCodeFor } from '../testing/totp.js';

const NEW_EMAIL = 'ana.nouvelle@famille.example';

describe.each(Object.entries(harnesses))(
  'Un changement de facteur ferme les autres sessions — %s',
  (_name, makeHarness) => {
    let harness: DatabaseHarness;
    let authApp: AuthApp;

    beforeEach(async () => {
      harness = await makeHarness();
      authApp = buildAuthApp(harness.database);
    });

    afterEach(async () => {
      await harness.dispose();
    });

    const isOpen = async (jar: CookieJar) =>
      (await sessionEmail(authApp.app, jar.header())) !== undefined;

    const otherDeviceByPassword = async () => {
      const jar = new CookieJar();
      const res = await signIn(authApp.app, ana.password);
      assert(res.status === 200, `connexion refusée (${String(res.status)})`);
      jar.store(res);
      return jar;
    };

    it('à l’activation de la double authentification', async () => {
      const laptop = await signUpAndVerify(authApp);
      const phone = await otherDeviceByPassword();

      await enableTwoFactor(authApp, laptop);

      expect({ laptop: await isOpen(laptop), phone: await isOpen(phone) }).toEqual({
        laptop: true,
        phone: false,
      });
    });

    it('à la désactivation de la double authentification', async () => {
      const laptop = await signUpAndVerify(authApp);
      const { totpURI } = await enableTwoFactor(authApp, laptop);
      const challenge = await signInWithPassword(authApp);
      const verified = await verifySecondFactor(authApp, 'totp', challenge, totpCodeFor(totpURI));
      assert(verified.status === 200, `second facteur refusé (${String(verified.status)})`);
      challenge.jar.store(verified);
      const phone = challenge.jar;

      const disabled = await postJson(
        authApp.app,
        '/api/auth/two-factor/disable',
        { password: ana.password },
        fromBrowser(authApp, laptop),
      );
      laptop.store(disabled);

      expect(disabled.status).toBe(200);
      expect({ laptop: await isOpen(laptop), phone: await isOpen(phone) }).toEqual({
        laptop: true,
        phone: false,
      });
    });

    it('au changement d’adresse email, sauf dans le navigateur qui ouvre le lien final', async () => {
      const laptop = await signUpAndVerify(authApp);
      const phone = await otherDeviceByPassword();
      await postJson(
        authApp.app,
        '/api/auth/change-email',
        { newEmail: NEW_EMAIL, callbackURL: SECURITY_PAGE },
        fromBrowser(authApp, laptop),
      );
      await openLink(authApp.app, linkSentTo(authApp.emails, ana.email, '/api/auth/verify-email'));

      await openLinkIn(
        authApp.app,
        linkSentTo(authApp.emails, NEW_EMAIL, '/api/auth/verify-email'),
        laptop,
      );

      expect(await sessionEmail(authApp.app, laptop.header())).toBe(NEW_EMAIL);
      expect(await isOpen(phone)).toBe(false);
    });

    it('au premier mot de passe d’un compte ouvert par lien magique', async () => {
      const laptop = await openSessionByMagicLink(authApp);
      await requestMagicLink(authApp.app);
      const phone = new CookieJar();
      phone.store(await openLink(authApp.app, magicLinkOf(authApp.emails)));
      assert(await isOpen(phone), 'seconde session non ouverte');

      const defined = await postJson(
        authApp.app,
        '/api/me/password',
        { newPassword: NEW_PASSWORD },
        fromBrowser(authApp, laptop),
      );

      expect(defined.status).toBe(204);
      expect({ laptop: await isOpen(laptop), phone: await isOpen(phone) }).toEqual({
        laptop: true,
        phone: false,
      });
    });
  },
);
