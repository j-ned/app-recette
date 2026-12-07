import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';
import { CookieJar } from '../testing/cookies.js';
import {
  ana,
  type AuthApp,
  bob,
  buildAuthApp,
  type DatabaseHarness,
  harnesses,
  linkSentTo,
  LOCAL,
  openLink,
  postJson,
  redirectedTo,
  SECURITY_PAGE,
  sessionCookie,
  sessionUser,
  signUp,
  signUpAndVerify,
  signUpAndVerifyAs,
} from '../testing/auth-spec-harness.js';

const NEW_EMAIL = 'ana.nouvelle@famille.example';

const requestEmailChange = (
  authApp: AuthApp,
  jar: CookieJar,
  newEmail: string,
  headers: Record<string, string> = {},
) =>
  postJson(
    authApp.app,
    '/api/auth/change-email',
    { newEmail, callbackURL: SECURITY_PAGE },
    { cookie: jar.header(), origin: authApp.origin, ...headers },
  );

const emailsSentAfter = (authApp: AuthApp, count: number) => authApp.emails.sent.slice(count);

const changeLinkTo = (authApp: AuthApp, to: string) =>
  linkSentTo(authApp.emails, to, '/api/auth/verify-email');

const signInWith = (authApp: AuthApp, email: string) =>
  postJson(authApp.app, '/api/auth/sign-in/email', { email, password: ana.password });

/** Ce qu’un tiers observe d’une réponse : statut, type et corps bruts. */
async function observedResponse(res: Response) {
  return { status: res.status, type: res.headers.get('content-type'), body: await res.text() };
}

describe.each(Object.entries(harnesses))(
  'Changement d’adresse email — %s',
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

    it('envoie un seul email, à l’ancienne adresse, et garde l’adresse du compte', async () => {
      const jar = await signUpAndVerify(authApp);
      const before = authApp.emails.sent.length;

      const res = await requestEmailChange(authApp, jar, NEW_EMAIL);

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ status: true });
      expect(emailsSentAfter(authApp, before).map((email) => email.to)).toEqual([ana.email]);
      expect((await sessionUser(authApp, jar)).email).toBe(ana.email);
    });

    it('pointe le lien de confirmation sur l’origine publique, retour vers la rubrique Sécurité', async () => {
      const jar = await signUpAndVerify(authApp);

      await requestEmailChange(authApp, jar, NEW_EMAIL);

      const link = changeLinkTo(authApp, ana.email);
      expect(link.origin).toBe(LOCAL.origin);
      expect(link.pathname).toBe('/api/auth/verify-email');
      expect(link.searchParams.get('callbackURL')).toBe(SECURITY_PAGE);
    });

    it('ne cite ni la nouvelle adresse ni le nom du compte dans l’email envoyé à l’ancienne', async () => {
      await signUp(authApp.app, { ...ana, name: 'Ana Dupont-Lefèvre', callbackURL: '/' });
      const jar = new CookieJar();
      jar.store(await openLink(authApp.app, changeLinkTo(authApp, ana.email)));
      const before = authApp.emails.sent.length;

      await requestEmailChange(authApp, jar, NEW_EMAIL);

      const [confirmation] = emailsSentAfter(authApp, before);
      assert(confirmation, 'un email de confirmation doit partir');
      expect(confirmation.subject).toBe('Confirmez le changement de votre adresse email');
      for (const part of [confirmation.subject, confirmation.text, confirmation.html]) {
        expect(part).not.toContain(NEW_EMAIL);
        expect(part).not.toContain('Dupont');
      }
    });

    it('envoie la vérification à la nouvelle adresse à l’ouverture du lien de l’ancienne, adresse inchangée', async () => {
      const jar = await signUpAndVerify(authApp);
      await requestEmailChange(authApp, jar, NEW_EMAIL);
      const before = authApp.emails.sent.length;

      const res = await openLink(authApp.app, changeLinkTo(authApp, ana.email));

      expect(res.status).toBe(302);
      expect(redirectedTo(res, authApp.origin)).toBe(SECURITY_PAGE);
      expect(emailsSentAfter(authApp, before).map((email) => email.to)).toEqual([NEW_EMAIL]);
      expect((await sessionUser(authApp, jar)).email).toBe(ana.email);
      expect((await signInWith(authApp, ana.email)).status).toBe(200);
    });

    it('change l’adresse à l’ouverture du lien de la nouvelle : la nouvelle connecte, l’ancienne plus', async () => {
      const jar = await signUpAndVerify(authApp);
      await requestEmailChange(authApp, jar, NEW_EMAIL);
      await openLink(authApp.app, changeLinkTo(authApp, ana.email));

      const res = await openLink(authApp.app, changeLinkTo(authApp, NEW_EMAIL));

      expect(res.status).toBe(302);
      expect(redirectedTo(res, authApp.origin)).toBe(SECURITY_PAGE);
      expect(sessionCookie(res)).toBeUndefined();
      const signedIn = new CookieJar();
      const signIn = await signInWith(authApp, NEW_EMAIL);
      signedIn.store(signIn);
      expect(signIn.status).toBe(200);
      const user = await sessionUser(authApp, signedIn);
      expect({ email: user.email, emailVerified: user.emailVerified }).toEqual({
        email: NEW_EMAIL,
        emailVerified: true,
      });
      expect((await signInWith(authApp, ana.email)).status).toBe(401);
    });

    it('répond comme au cas nominal quand la nouvelle adresse a déjà un compte, sans envoyer d’email', async () => {
      await signUpAndVerifyAs(authApp, bob);
      const jar = await signUpAndVerifyAs(authApp, ana);
      const before = authApp.emails.sent.length;

      const taken = await observedResponse(await requestEmailChange(authApp, jar, bob.email));
      const sentForTaken = emailsSentAfter(authApp, before);
      const nominal = await observedResponse(await requestEmailChange(authApp, jar, NEW_EMAIL));

      expect(nominal).toMatchObject({ status: 200, body: '{"status":true}' });
      expect(taken).toEqual(nominal);
      expect(sentForTaken).toEqual([]);
      expect((await sessionUser(authApp, jar)).email).toBe(ana.email);
    });

    it.each([
      ['la même adresse', ana.email],
      ['la même adresse écrite avec une autre casse', 'ANA@Famille.example'],
      ['une adresse invalide', 'ana.nouvelle@'],
      ['une adresse vide', ''],
    ])('refuse 400 %s, sans envoyer d’email', async (_cas, newEmail) => {
      const jar = await signUpAndVerify(authApp);
      const before = authApp.emails.sent.length;

      const res = await requestEmailChange(authApp, jar, newEmail);

      expect(res.status).toBe(400);
      expect(emailsSentAfter(authApp, before)).toEqual([]);
      expect((await sessionUser(authApp, jar)).email).toBe(ana.email);
    });

    it('n’exige aucune autre preuve que les liens : session ouverte il y a une heure acceptée', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const openedAt = Date.UTC(2026, 10, 8, 12, 0, 0);
      vi.setSystemTime(openedAt);
      const jar = await signUpAndVerify(authApp);
      vi.setSystemTime(openedAt + 60 * 60_000);
      const before = authApp.emails.sent.length;

      const res = await requestEmailChange(authApp, jar, NEW_EMAIL);

      expect(res.status).toBe(200);
      expect(emailsSentAfter(authApp, before).map((email) => email.to)).toEqual([ana.email]);
    });

    it('refuse 401 une demande sans session, sans envoyer d’email', async () => {
      const res = await postJson(
        authApp.app,
        '/api/auth/change-email',
        { newEmail: NEW_EMAIL, callbackURL: SECURITY_PAGE },
        { origin: authApp.origin },
      );

      expect(res.status).toBe(401);
      expect(authApp.emails.sent).toEqual([]);
    });

    it('refuse 403 une demande avec cookie venue d’une origine étrangère, sans envoyer d’email', async () => {
      const jar = await signUpAndVerify(authApp);
      const before = authApp.emails.sent.length;

      const res = await requestEmailChange(authApp, jar, NEW_EMAIL, {
        origin: 'https://evil.example',
      });

      expect(res.status).toBe(403);
      expect(emailsSentAfter(authApp, before)).toEqual([]);
    });
  },
);
