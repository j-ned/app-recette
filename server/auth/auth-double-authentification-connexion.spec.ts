import type { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';
import { GetSessionResponseSchema } from '../../src/app/core/models/session.model.js';
import * as schema from '../db/schema.js';
import { CookieJar, setCookies } from '../testing/cookies.js';
import {
  GOOGLE,
  type GoogleProfile,
  signedGoogleIdToken,
  stubGoogleCertsEndpoint,
  stubGoogleTokenEndpoint,
} from '../testing/google.js';
import { totpCodeFor } from '../testing/totp.js';
import { migratedPglite } from '../testing/pglite.js';
import {
  ana,
  ANA_GOOGLE,
  type AuthApp,
  authorizationUrlOf,
  buildAuthApp,
  type Challenge,
  changePassword,
  type DatabaseHarness,
  enableTwoFactor,
  fromBrowser,
  harnesses,
  linkGoogle,
  linkSentTo,
  LOCAL,
  magicLinkOf,
  mySessions,
  NEW_PASSWORD,
  openLink,
  postJson,
  providersOf,
  redirectedTo,
  requestMagicLink,
  SECURITY_PAGE,
  sessionEmail,
  sessionUser,
  signInWithPassword,
  signUpAndVerify,
  tokenField,
  TWO_FACTOR_NOW,
  updateUser,
  verifySecondFactor,
  wrongTotpOf,
} from '../testing/auth-spec-harness.js';

const SIGN_IN_PAGE_REFUSAL = '/connexion?error=second_factor_required';

const MINUTE_MS = 60_000;

/** Codes faux successifs sur un même défi ; renvoie les statuts reçus. */
async function failVerifications(
  authApp: AuthApp,
  challenge: Challenge,
  totpURI: string,
  count: number,
  ip?: string,
): Promise<number[]> {
  const statuses: number[] = [];
  while (statuses.length < count) {
    const res = await verifySecondFactor(authApp, 'totp', challenge, wrongTotpOf(totpURI), ip);
    statuses.push(res.status);
  }
  return statuses;
}

/** Ce que garde un navigateur, et ce que vaut tout jeton de session émis, même effacé ensuite. */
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

const signInWithGoogleIdToken = (authApp: AuthApp, profile: GoogleProfile) =>
  postJson(
    authApp.app,
    '/api/auth/sign-in/social',
    { provider: 'google', idToken: { token: signedGoogleIdToken(profile) }, callbackURL: '/' },
    { origin: authApp.origin },
  );

/** Connexion Google par redirection : autorisation demandée, puis retour de Google avec un code. */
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
  'Double authentification à la connexion — %s',
  (_name, makeHarness) => {
    let harness: DatabaseHarness;
    let authApp: AuthApp;

    beforeEach(async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(TWO_FACTOR_NOW);
      harness = await makeHarness();
      authApp = buildAuthApp(harness.database, LOCAL, { google: GOOGLE });
    });

    afterEach(async () => {
      vi.useRealTimers();
      vi.restoreAllMocks();
      await harness.dispose();
    });

    it('demande le second facteur après le mot de passe, sans ouvrir de session, défi en cookie HttpOnly', async () => {
      await enableTwoFactor(authApp, await signUpAndVerify(authApp));

      const { res, jar } = await signInWithPassword(authApp);

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ twoFactorRedirect: true, twoFactorMethods: ['totp'] });
      await expectNoSessionOpenedBy(authApp, res);
      const challenge = setCookies(res).find((cookie) => cookie.name === 'rf.two_factor');
      assert(challenge, 'aucun cookie de défi posé');
      expect(challenge.value).toMatch(/\S/);
      expect(challenge.attributes).toContain('httponly');
      expect(await sessionEmail(authApp.app, jar.header())).toBeUndefined();
    });

    it('ouvre la session avec le code de l’application, sans exposer de jeton', async () => {
      const { totpURI } = await enableTwoFactor(authApp, await signUpAndVerify(authApp));
      const challenge = await signInWithPassword(authApp);

      const res = await verifySecondFactor(authApp, 'totp', challenge, totpCodeFor(totpURI));

      expect(res.status).toBe(200);
      expect(tokenField(await res.json())).toBeNull();
      challenge.jar.store(res);
      expect(challenge.jar.header()).not.toContain('two_factor');
      expect(await sessionEmail(authApp.app, challenge.jar.header())).toBe(ana.email);
    });

    it('refuse 401 INVALID_CODE un code faux, sans ouvrir de session', async () => {
      const { totpURI } = await enableTwoFactor(authApp, await signUpAndVerify(authApp));
      const challenge = await signInWithPassword(authApp);

      const res = await verifySecondFactor(authApp, 'totp', challenge, wrongTotpOf(totpURI));

      expect(res.status).toBe(401);
      expect(await res.json()).toMatchObject({ code: 'INVALID_CODE' });
      await expectNoSessionOpenedBy(authApp, res);
    });

    it('ouvre la session avec un code de secours, sans exposer de jeton', async () => {
      const { backupCodes } = await enableTwoFactor(authApp, await signUpAndVerify(authApp));
      const [backupCode = ''] = backupCodes;
      const challenge = await signInWithPassword(authApp);

      const res = await verifySecondFactor(authApp, 'backup-code', challenge, backupCode);

      expect(res.status).toBe(200);
      expect(tokenField(await res.json())).toBeNull();
      challenge.jar.store(res);
      expect(await sessionEmail(authApp.app, challenge.jar.header())).toBe(ana.email);
    });

    it('refuse 401 INVALID_BACKUP_CODE un code de secours déjà utilisé', async () => {
      const { backupCodes } = await enableTwoFactor(authApp, await signUpAndVerify(authApp));
      const [backupCode = ''] = backupCodes;
      await verifySecondFactor(
        authApp,
        'backup-code',
        await signInWithPassword(authApp),
        backupCode,
      );
      const replay = await signInWithPassword(authApp);

      const res = await verifySecondFactor(authApp, 'backup-code', replay, backupCode);

      expect(res.status).toBe(401);
      expect(await res.json()).toMatchObject({ code: 'INVALID_BACKUP_CODE' });
      await expectNoSessionOpenedBy(authApp, res);
    });

    it('brûle le défi au 6ᵉ essai après 5 codes faux, même juste, puis accepte une nouvelle connexion', async () => {
      const { totpURI } = await enableTwoFactor(authApp, await signUpAndVerify(authApp));
      const challenge = await signInWithPassword(authApp);
      const failures = await failVerifications(authApp, challenge, totpURI, 5);

      const burnt = await verifySecondFactor(authApp, 'totp', challenge, totpCodeFor(totpURI));

      expect(failures).toEqual([401, 401, 401, 401, 401]);
      expect(burnt.status).toBe(400);
      expect(await burnt.json()).toMatchObject({ code: 'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE' });
      await expectNoSessionOpenedBy(authApp, burnt);
      const restart = await signInWithPassword(authApp);
      const accepted = await verifySecondFactor(authApp, 'totp', restart, totpCodeFor(totpURI));
      expect(accepted.status).toBe(200);
    });

    it('verrouille le compte 15 minutes après 10 échecs consécutifs : 429 ACCOUNT_TEMPORARILY_LOCKED même avec le bon code', async () => {
      const { totpURI } = await enableTwoFactor(authApp, await signUpAndVerify(authApp));
      for (const ip of ['192.0.2.1', '192.0.2.2']) {
        const challenge = await signInWithPassword(authApp, ip);
        await failVerifications(authApp, challenge, totpURI, 5, ip);
      }
      const afterLock = await signInWithPassword(authApp, '192.0.2.3');

      const locked = await verifySecondFactor(
        authApp,
        'totp',
        afterLock,
        totpCodeFor(totpURI),
        '192.0.2.3',
      );

      expect(locked.status).toBe(429);
      expect(await locked.json()).toMatchObject({ code: 'ACCOUNT_TEMPORARILY_LOCKED' });
      await expectNoSessionOpenedBy(authApp, locked);
      vi.setSystemTime(Date.now() + 15 * MINUTE_MS + 1_000);
      const later = await signInWithPassword(authApp, '192.0.2.4');
      const unlocked = await verifySecondFactor(
        authApp,
        'totp',
        later,
        totpCodeFor(totpURI),
        '192.0.2.4',
      );
      expect(unlocked.status).toBe(200);
    });

    it.each(['totp', 'backup-code'] as const)(
      'refuse 400 problem+json une vérification %s qui demande un appareil de confiance, sans session ni cookie d’appareil',
      async (kind) => {
        const { totpURI, backupCodes } = await enableTwoFactor(
          authApp,
          await signUpAndVerify(authApp),
        );
        const code = kind === 'totp' ? totpCodeFor(totpURI) : (backupCodes[0] ?? '');
        const { jar } = await signInWithPassword(authApp);

        const res = await postJson(
          authApp.app,
          `/api/auth/two-factor/verify-${kind}`,
          { code, trustDevice: true },
          fromBrowser(authApp, jar),
        );

        expect(res.status).toBe(400);
        expect(res.headers.get('content-type')).toContain('application/problem+json');
        expect(setCookies(res).map((cookie) => cookie.name)).not.toContain('rf.trust_device');
        await expectNoSessionOpenedBy(authApp, res);
      },
    );

    it('redemande le code à la connexion suivante du même navigateur après une demande d’appareil de confiance', async () => {
      const { totpURI } = await enableTwoFactor(authApp, await signUpAndVerify(authApp));
      const { jar } = await signInWithPassword(authApp);
      jar.store(
        await postJson(
          authApp.app,
          '/api/auth/two-factor/verify-totp',
          { code: totpCodeFor(totpURI), trustDevice: true },
          fromBrowser(authApp, jar),
        ),
      );

      const next = await postJson(
        authApp.app,
        '/api/auth/sign-in/email',
        { email: ana.email, password: ana.password },
        fromBrowser(authApp, jar),
      );

      expect(next.status).toBe(200);
      expect(await next.json()).toEqual({ twoFactorRedirect: true, twoFactorMethods: ['totp'] });
    });

    it('refuse la session d’un lien magique et renvoie vers la connexion par mot de passe', async () => {
      await enableTwoFactor(authApp, await signUpAndVerify(authApp));
      await requestMagicLink(authApp.app);

      const res = await openLink(authApp.app, magicLinkOf(authApp.emails));

      expect(res.status).toBe(302);
      expect(redirectedTo(res, authApp.origin)).toBe(SIGN_IN_PAGE_REFUSAL);
      await expectNoSessionOpenedBy(authApp, res);
    });

    it('ne garde en base aucune session ouverte par le lien magique refusé', async () => {
      const jar = await signUpAndVerify(authApp);
      await enableTwoFactor(authApp, jar);
      await requestMagicLink(authApp.app);

      await openLink(authApp.app, magicLinkOf(authApp.emails));

      expect((await mySessions(authApp, jar)).map((session) => session.current)).toEqual([true]);
    });

    it('refuse la session du retour de Google et renvoie vers la connexion par mot de passe', async () => {
      const jar = await signUpAndVerify(authApp);
      await linkGoogle(authApp, jar, ANA_GOOGLE);
      await enableTwoFactor(authApp, jar);

      const res = await signInThroughGoogleCallback(authApp, ANA_GOOGLE);

      expect(res.status).toBe(302);
      expect(redirectedTo(res, authApp.origin)).toBe(SIGN_IN_PAGE_REFUSAL);
      await expectNoSessionOpenedBy(authApp, res);
      expect((await mySessions(authApp, jar)).map((session) => session.current)).toEqual([true]);
    });

    it('refuse 403 SECOND_FACTOR_REQUIRED la connexion Google par jeton d’identité', async () => {
      const jar = await signUpAndVerify(authApp);
      await linkGoogle(authApp, jar, ANA_GOOGLE);
      await enableTwoFactor(authApp, jar);
      stubGoogleCertsEndpoint();

      const res = await signInWithGoogleIdToken(authApp, ANA_GOOGLE);

      expect(res.status).toBe(403);
      expect(res.headers.get('content-type')).toContain('application/json');
      expect(await res.json()).toMatchObject({ code: 'SECOND_FACTOR_REQUIRED' });
      await expectNoSessionOpenedBy(authApp, res);
      expect((await mySessions(authApp, jar)).map((session) => session.current)).toEqual([true]);
    });

    it('laisse un compte 2FA connecté modifier son nom sans perdre sa session', async () => {
      const jar = await signUpAndVerify(authApp);
      await enableTwoFactor(authApp, jar);

      const res = await updateUser(authApp, jar, { name: 'Ana Dupont' });

      expect(res.status).toBe(200);
      jar.store(res);
      expect((await sessionUser(authApp, jar)).name).toBe('Ana Dupont');
    });

    it('laisse un compte 2FA connecté changer son mot de passe et garder la session reposée', async () => {
      const jar = await signUpAndVerify(authApp);
      await enableTwoFactor(authApp, jar);

      const res = await changePassword(authApp, jar, {
        currentPassword: ana.password,
        newPassword: NEW_PASSWORD,
        revokeOtherSessions: true,
      });

      expect(res.status).toBe(200);
      jar.store(res);
      expect(await sessionEmail(authApp.app, jar.header())).toBe(ana.email);
    });

    it('laisse un compte 2FA connecté lier Google sans perdre sa session', async () => {
      const jar = await signUpAndVerify(authApp);
      await enableTwoFactor(authApp, jar);

      const res = await linkGoogle(authApp, jar, ANA_GOOGLE);

      expect(redirectedTo(res, authApp.origin)).toBe(SECURITY_PAGE);
      jar.store(res);
      expect(await providersOf(authApp, jar)).toEqual(['credential', 'google']);
      expect(await sessionEmail(authApp.app, jar.header())).toBe(ana.email);
    });

    it('expose le drapeau de double authentification dans une session conforme au schéma partagé', async () => {
      const jar = await signUpAndVerify(authApp);
      await enableTwoFactor(authApp, jar);

      const res = await authApp.app.request('/api/auth/get-session', {
        headers: { cookie: jar.header() },
      });

      expect(GetSessionResponseSchema.parse(await res.json())?.user).toMatchObject({
        email: ana.email,
        twoFactorEnabled: true,
      });
    });
  },
);

describe.each(Object.entries(harnesses))(
  'Connexion sans mot de passe d’un compte sans 2FA, inchangée — %s',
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

    it('ouvre la session au retour de Google et ramène à l’adresse demandée', async () => {
      await linkGoogle(authApp, await signUpAndVerify(authApp), ANA_GOOGLE);

      const res = await signInThroughGoogleCallback(authApp, ANA_GOOGLE);

      expect(res.status).toBe(302);
      expect(redirectedTo(res, authApp.origin)).toBe('/');
      const jar = new CookieJar();
      jar.store(res);
      expect(await sessionEmail(authApp.app, jar.header())).toBe(ana.email);
    });

    it('ouvre la session de la connexion Google par jeton d’identité, sans exposer de jeton', async () => {
      await linkGoogle(authApp, await signUpAndVerify(authApp), ANA_GOOGLE);
      stubGoogleCertsEndpoint();

      const res = await signInWithGoogleIdToken(authApp, ANA_GOOGLE);

      expect(res.status).toBe(200);
      expect(tokenField(await res.json())).toBeNull();
      const jar = new CookieJar();
      jar.store(res);
      expect(await sessionEmail(authApp.app, jar.header())).toBe(ana.email);
    });

    it('ouvre la session par mot de passe seul, sans défi', async () => {
      await signUpAndVerify(authApp);

      const { res, jar } = await signInWithPassword(authApp);

      expect(res.status).toBe(200);
      expect(await res.json()).not.toHaveProperty('twoFactorRedirect');
      expect(await sessionEmail(authApp.app, jar.header())).toBe(ana.email);
    });
  },
);

describe('Double authentification — adresse redevenue non vérifiée (Postgres)', () => {
  let client: PGlite;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let authApp: AuthApp;

  beforeEach(async () => {
    client = await migratedPglite();
    db = drizzle({ client, schema });
    authApp = buildAuthApp({ kind: 'drizzle', db });
  });

  afterEach(async () => {
    await client.close();
  });

  it('refuse la session ouverte par la vérification de l’adresse et renvoie vers la connexion', async () => {
    const jar = await signUpAndVerify(authApp);
    await enableTwoFactor(authApp, jar);
    await client.query(`UPDATE users SET email_verified = FALSE WHERE email = $1`, [ana.email]);
    const resend = await postJson(authApp.app, '/api/auth/send-verification-email', {
      email: ana.email,
      callbackURL: '/',
    });
    assert(resend.status === 200, `renvoi refusé (${String(resend.status)})`);

    const res = await openLink(
      authApp.app,
      linkSentTo(authApp.emails, ana.email, '/api/auth/verify-email'),
    );

    expect(res.status).toBe(302);
    expect(redirectedTo(res, authApp.origin)).toBe(SIGN_IN_PAGE_REFUSAL);
    await expectNoSessionOpenedBy(authApp, res);
  });
});
