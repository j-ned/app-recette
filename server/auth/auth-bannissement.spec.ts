import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';
import { decideAccountAction } from '../admin/account-action.js';
import { anAdminActor } from '../testing/admin.js';
import { CookieJar, setCookies } from '../testing/cookies.js';
import {
  GOOGLE,
  type GoogleProfile,
  signedGoogleIdToken,
  stubGoogleCertsEndpoint,
  stubGoogleTokenEndpoint,
} from '../testing/google.js';
import { totpCodeFor } from '../testing/totp.js';
import {
  ana,
  ANA_GOOGLE,
  type AuthApp,
  authorizationUrlOf,
  buildAuthApp,
  type DatabaseHarness,
  enableTwoFactor,
  harnesses,
  linkGoogle,
  LOCAL,
  magicLinkOf,
  openLink,
  postJson,
  redirectedTo,
  requestMagicLink,
  sessionEmail,
  signIn,
  signInWithPassword,
  signUp,
  signUpAndVerify,
  verificationLink,
  verifySecondFactor,
} from '../testing/auth-spec-harness.js';

const BANNED_SIGN_IN_PAGE = '/connexion?error=BANNED_USER';
const MINUTE_MS = 60_000;

const actor = anAdminActor();

/** Cible obtenue comme une route admin l'obtient : lecture, puis décision. */
async function manageableAna(authApp: AuthApp) {
  const { administration } = authApp.auth;
  const { items } = await administration.list({ search: ana.email, offset: 0, limit: 1 });
  const [listed] = items;
  assert(listed, 'compte d’Ana introuvable');
  const decision = decideAccountAction(actor, await administration.find(listed.id));
  assert(decision.kind === 'allowed', `action refusée (${decision.kind})`);
  return decision.target;
}

async function banAna(authApp: AuthApp, expiresAt: Date | null = null): Promise<void> {
  await authApp.auth.administration.ban(await manageableAna(authApp), {
    reason: 'Spam répété',
    expiresAt,
  });
}

async function expectNoSessionOpenedBy(authApp: AuthApp, res: Response): Promise<void> {
  const jar = new CookieJar();
  jar.store(res);
  expect(jar.header()).not.toContain('session_token');
  const emitted = setCookies(res).filter(
    (cookie) => cookie.name.endsWith('.session_token') && cookie.value !== '',
  );
  for (const cookie of emitted) {
    expect(await sessionEmail(authApp.app, `${cookie.name}=${cookie.value}`)).toBeUndefined();
  }
}

async function signInThroughGoogleCallback(authApp: AuthApp, profile: GoogleProfile) {
  const jar = new CookieJar();
  const start = await postJson(
    authApp.app,
    '/api/auth/sign-in/social',
    { provider: 'google', callbackURL: '/', errorCallbackURL: '/connexion', disableRedirect: true },
    { origin: authApp.origin },
  );
  assert(start.status === 200, `connexion Google refusée (${String(start.status)})`);
  jar.store(start);
  const state = authorizationUrlOf(await start.json()).searchParams.get('state');
  assert(state, 'aucun state dans l’URL d’autorisation');
  const fetchSpy = stubGoogleTokenEndpoint(profile);
  try {
    return await authApp.app.request(
      `/api/auth/callback/google?code=code-factice&state=${encodeURIComponent(state)}`,
      { headers: { cookie: jar.header() } },
    );
  } finally {
    fetchSpy.mockRestore();
  }
}

describe.each(Object.entries(harnesses))(
  'Connexion d’un compte banni — %s',
  (_name, makeHarness) => {
    let harness: DatabaseHarness;
    let authApp: AuthApp;

    beforeEach(async () => {
      harness = await makeHarness();
      authApp = buildAuthApp(harness.database, LOCAL, { google: GOOGLE });
    });

    afterEach(async () => {
      vi.restoreAllMocks();
      await harness.dispose();
    });

    it('refuse la connexion par mot de passe d’un compte banni avec le code BANNED_USER', async () => {
      await signUpAndVerify(authApp);
      await banAna(authApp);

      const res = await signIn(authApp.app, ana.password);

      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ code: 'BANNED_USER' });
      await expectNoSessionOpenedBy(authApp, res);
    });

    it('refuse le mot de passe faux d’un compte banni comme un mot de passe faux', async () => {
      await signUpAndVerify(authApp);
      await banAna(authApp);

      const res = await signIn(authApp.app, 'mauvais-mot-de-passe');

      expect(res.status).toBe(401);
      expect(await res.json()).toMatchObject({ code: 'INVALID_EMAIL_OR_PASSWORD' });
    });

    it('renvoie le lien magique d’un compte banni vers la connexion avec error=BANNED_USER', async () => {
      await signUpAndVerify(authApp);
      await banAna(authApp);
      await requestMagicLink(authApp.app);

      const res = await openLink(authApp.app, magicLinkOf(authApp.emails));

      expect(res.status).toBe(302);
      expect(redirectedTo(res, authApp.origin)).toBe(BANNED_SIGN_IN_PAGE);
      await expectNoSessionOpenedBy(authApp, res);
    });

    it('renvoie la connexion Google d’un compte banni vers la connexion avec error=BANNED_USER', async () => {
      await linkGoogle(authApp, await signUpAndVerify(authApp), ANA_GOOGLE);
      await banAna(authApp);

      const res = await signInThroughGoogleCallback(authApp, ANA_GOOGLE);

      expect(res.status).toBe(302);
      const location = new URL(res.headers.get('location') ?? '', authApp.origin);
      expect(location.pathname).toBe('/connexion');
      expect(location.searchParams.get('error')).toBe('BANNED_USER');
      await expectNoSessionOpenedBy(authApp, res);
    });

    it('refuse 403 BANNED_USER la connexion Google par jeton d’identité d’un compte banni', async () => {
      await linkGoogle(authApp, await signUpAndVerify(authApp), ANA_GOOGLE);
      await banAna(authApp);
      stubGoogleCertsEndpoint();

      const res = await postJson(
        authApp.app,
        '/api/auth/sign-in/social',
        {
          provider: 'google',
          idToken: { token: signedGoogleIdToken(ANA_GOOGLE) },
          callbackURL: '/',
        },
        { origin: authApp.origin },
      );

      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ code: 'BANNED_USER' });
      await expectNoSessionOpenedBy(authApp, res);
    });

    it('refuse la vérification du second facteur d’un compte banni entre les deux étapes', async () => {
      const { totpURI } = await enableTwoFactor(authApp, await signUpAndVerify(authApp));
      const challenge = await signInWithPassword(authApp);
      expect(await challenge.res.json()).toMatchObject({ twoFactorRedirect: true });
      await banAna(authApp);

      const res = await verifySecondFactor(authApp, 'totp', challenge, totpCodeFor(totpURI));

      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ code: 'BANNED_USER' });
      await expectNoSessionOpenedBy(authApp, res);
    });

    it('refuse la connexion automatique après vérification d’email d’un compte banni', async () => {
      await signUp(authApp.app);
      await banAna(authApp);

      const res = await openLink(authApp.app, verificationLink(authApp.emails));

      expect(res.status).toBe(302);
      expect(redirectedTo(res, authApp.origin)).toBe(BANNED_SIGN_IN_PAGE);
      await expectNoSessionOpenedBy(authApp, res);
    });

    it('rétablit la connexion par mot de passe après débannissement', async () => {
      await signUpAndVerify(authApp);
      await banAna(authApp);

      await authApp.auth.administration.unban(await manageableAna(authApp));

      const res = await signIn(authApp.app, ana.password);
      expect(res.status).toBe(200);
      const jar = new CookieJar();
      jar.store(res);
      expect(await sessionEmail(authApp.app, jar.header())).toBe(ana.email);
    });

    it('laisse se connecter un compte dont le bannissement est échu', async () => {
      await signUpAndVerify(authApp);
      await banAna(authApp, new Date(Date.now() - MINUTE_MS));

      const res = await signIn(authApp.app, ana.password);

      expect(res.status).toBe(200);
      const jar = new CookieJar();
      jar.store(res);
      expect(await sessionEmail(authApp.app, jar.header())).toBe(ana.email);
    });

    it('refuse encore la connexion d’un compte dont le bannissement court toujours', async () => {
      await signUpAndVerify(authApp);
      await banAna(authApp, new Date(Date.now() + MINUTE_MS));

      const res = await signIn(authApp.app, ana.password);

      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ code: 'BANNED_USER' });
    });
  },
);
