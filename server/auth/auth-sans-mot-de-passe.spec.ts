import type { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { afterEach, assert, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import * as schema from '../db/schema.js';
import { CookieJar, setCookies } from '../testing/cookies.js';
import { GOOGLE } from '../testing/google.js';
import { createResendEmailSender } from './email.js';
import { migratedPglite } from '../testing/pglite.js';
import {
  ana,
  type AuthApp,
  authorizationUrlOf,
  buildAuthApp,
  type DatabaseHarness,
  harnesses,
  linkSentTo,
  LOCAL,
  magicLinkOf,
  openLink,
  postJson,
  PRODUCTION,
  requestMagicLink,
  sessionCookie,
  sessionEmail,
  signIn,
  signUp,
  signUpAndVerify,
  verificationLink,
} from '../testing/auth-spec-harness.js';

const linkPath = (link: URL) => link.pathname + link.search;

const requestPasswordReset = (app: AuthApp['app'], email: string = ana.email) =>
  postJson(app, '/api/auth/request-password-reset', {
    email,
    redirectTo: '/reinitialiser-mot-de-passe',
  });

const resetPassword = (app: AuthApp['app'], token: string, newPassword: string) =>
  postJson(app, '/api/auth/reset-password', { token, newPassword });

/** Le lien de réinitialisation redirige vers l’écran du front, jeton en query. */
async function resetTokenFrom(authApp: AuthApp): Promise<string> {
  const res = await openLink(
    authApp.app,
    linkSentTo(authApp.emails, ana.email, '/api/auth/reset-password/'),
  );
  const location = res.headers.get('location');
  assert(location, 'aucune redirection depuis le lien de réinitialisation');
  const token = new URL(location, authApp.origin).searchParams.get('token');
  assert(token, 'aucun jeton dans la redirection');
  return token;
}

describe.each(Object.entries(harnesses))('Lien magique — %s', (_name, makeHarness) => {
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

  it('envoie un lien qui pointe sur l’origine publique du front, retour vers /', async () => {
    const res = await requestMagicLink(authApp.app);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: true });
    expect(authApp.emails.sent.map((email) => email.to)).toEqual([ana.email]);
    const link = magicLinkOf(authApp.emails);
    expect(link.origin).toBe(LOCAL.origin);
    expect(link.pathname).toBe('/api/auth/magic-link/verify');
    expect(link.searchParams.get('callbackURL')).toBe('/');
  });

  it('ouvre une session HttpOnly à l’ouverture du lien et redirige vers /', async () => {
    await requestMagicLink(authApp.app);

    const res = await openLink(authApp.app, magicLinkOf(authApp.emails));

    expect(res.status).toBe(302);
    expect(new URL(res.headers.get('location') ?? '', LOCAL.origin).href).toBe(`${LOCAL.origin}/`);
    const cookie = sessionCookie(res);
    assert(cookie, 'aucun cookie de session posé');
    expect(cookie.name).toBe('rf.session_token');
    expect(cookie.attributes).toContain('httponly');
    const jar = new CookieJar();
    jar.store(res);
    expect(await sessionEmail(authApp.app, jar.header())).toBe(ana.email);
  });

  it('n’ouvre aucune session à la seconde ouverture du même lien', async () => {
    await requestMagicLink(authApp.app);
    const link = magicLinkOf(authApp.emails);
    await openLink(authApp.app, link);

    const replay = await openLink(authApp.app, link);

    expect(replay.status).toBe(302);
    expect(sessionCookie(replay)).toBeUndefined();
    const location = new URL(replay.headers.get('location') ?? '', LOCAL.origin);
    expect(location.searchParams.get('error')).toBe('INVALID_TOKEN');
  });

  it('refuse 403 INVALID_CALLBACK_URL un retour vers une origine étrangère, sans envoyer d’email', async () => {
    const res = await requestMagicLink(authApp.app, {
      email: ana.email,
      callbackURL: 'https://evil.example',
    });

    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'INVALID_CALLBACK_URL' });
    expect(authApp.emails.sent).toEqual([]);
  });

  it('accepte encore le lien neuf minutes après la demande', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const requestedAt = Date.UTC(2026, 10, 7, 12, 0, 0);
    vi.setSystemTime(requestedAt);
    await requestMagicLink(authApp.app);
    vi.setSystemTime(requestedAt + 9 * 60_000);

    const res = await openLink(authApp.app, magicLinkOf(authApp.emails));

    expect(sessionCookie(res)?.value).toMatch(/\S/);
  });

  it('refuse le lien plus de dix minutes après la demande', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const requestedAt = Date.UTC(2026, 10, 7, 12, 0, 0);
    vi.setSystemTime(requestedAt);
    await requestMagicLink(authApp.app);
    vi.setSystemTime(requestedAt + 10 * 60_000 + 1_000);

    const res = await openLink(authApp.app, magicLinkOf(authApp.emails));

    expect(sessionCookie(res)).toBeUndefined();
    const location = new URL(res.headers.get('location') ?? '', LOCAL.origin);
    expect(location.searchParams.get('error')).toBe('INVALID_TOKEN');
  });
});

describe('Lien magique — Postgres (stockage du jeton)', () => {
  let client: PGlite;
  let db: ReturnType<typeof drizzle<typeof schema>>;

  beforeEach(async () => {
    client = await migratedPglite();
    db = drizzle({ client, schema });
  });

  afterEach(async () => {
    await client.close();
  });

  it('ne stocke que l’empreinte du jeton envoyé par email', async () => {
    const authApp = buildAuthApp({ kind: 'drizzle', db });
    await requestMagicLink(authApp.app);
    const sentToken = magicLinkOf(authApp.emails).searchParams.get('token');
    assert(sentToken, 'aucun jeton dans le lien');

    const rows = await db.select().from(schema.verifications);

    const magicLinkRows = rows.filter((row) => row.identifier.startsWith('magic-link:'));
    expect(magicLinkRows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(sentToken);
  });
});

describe.each(Object.entries(harnesses))('Mot de passe oublié — %s', (_name, makeHarness) => {
  let harness: DatabaseHarness;
  let authApp: AuthApp;

  beforeEach(async () => {
    harness = await makeHarness();
    authApp = buildAuthApp(harness.database);
  });

  afterEach(async () => {
    await harness.dispose();
  });

  it('envoie un lien qui ramène sur l’écran de réinitialisation du front, jeton en query', async () => {
    await signUpAndVerify(authApp);

    const res = await requestPasswordReset(authApp.app);

    expect(res.status).toBe(200);
    const link = linkSentTo(authApp.emails, ana.email, '/api/auth/reset-password/');
    expect(link.origin).toBe(LOCAL.origin);
    const redirect = await openLink(authApp.app, link);
    expect(redirect.status).toBe(302);
    const location = new URL(redirect.headers.get('location') ?? '', LOCAL.origin);
    expect(location.origin).toBe(LOCAL.origin);
    expect(location.pathname).toBe('/reinitialiser-mot-de-passe');
    expect(location.searchParams.get('token')).toMatch(/\S/);
  });

  it('remplace le mot de passe : l’ancien est refusé, le nouveau ouvre une session', async () => {
    await signUpAndVerify(authApp);
    await requestPasswordReset(authApp.app);
    const token = await resetTokenFrom(authApp);

    const res = await resetPassword(authApp.app, token, 'nouveau-mot-de-passe-solide');

    expect(res.status).toBe(200);
    const old = await signIn(authApp.app, ana.password);
    const renewed = await signIn(authApp.app, 'nouveau-mot-de-passe-solide');
    expect(old.status).toBe(401);
    expect(sessionCookie(old)).toBeUndefined();
    expect(renewed.status).toBe(200);
    expect(sessionCookie(renewed)?.value).toMatch(/\S/);
  });

  it('répond pareil à une demande pour un email inconnu, sans envoyer d’email', async () => {
    await signUpAndVerify(authApp);
    const unknown = 'inconnu@famille.example';

    const known = await requestPasswordReset(authApp.app);
    const stranger = await requestPasswordReset(authApp.app, unknown);

    expect(known.status).toBe(200);
    expect(stranger.status).toBe(known.status);
    expect(await stranger.json()).toEqual(await known.json());
    expect(authApp.emails.sent.filter((email) => email.to === unknown)).toEqual([]);
    expect(authApp.emails.sent.filter((email) => email.to === ana.email)).toHaveLength(2);
  });

  it('refuse une seconde réinitialisation avec le même jeton', async () => {
    await signUpAndVerify(authApp);
    await requestPasswordReset(authApp.app);
    const token = await resetTokenFrom(authApp);
    await resetPassword(authApp.app, token, 'nouveau-mot-de-passe-solide');

    const replay = await resetPassword(authApp.app, token, 'mot-de-passe-du-rejeu');

    expect(replay.status).toBe(400);
    expect(await replay.json()).toMatchObject({ code: 'INVALID_TOKEN' });
    expect((await signIn(authApp.app, 'mot-de-passe-du-rejeu')).status).toBe(401);
    expect((await signIn(authApp.app, 'nouveau-mot-de-passe-solide')).status).toBe(200);
  });

  it('ferme les sessions ouvertes avant la réinitialisation', async () => {
    const jar = await signUpAndVerify(authApp);
    await requestPasswordReset(authApp.app);
    const token = await resetTokenFrom(authApp);

    await resetPassword(authApp.app, token, 'nouveau-mot-de-passe-solide');

    expect(await sessionEmail(authApp.app, jar.header())).toBeUndefined();
  });

  it('refuse un autre lien de réinitialisation émis avant celui qui a servi', async () => {
    await signUpAndVerify(authApp);
    await requestPasswordReset(authApp.app);
    const earlier = await resetTokenFrom(authApp);
    await requestPasswordReset(authApp.app);
    const used = await resetTokenFrom(authApp);
    await resetPassword(authApp.app, used, 'nouveau-mot-de-passe-solide');

    const sibling = await resetPassword(authApp.app, earlier, 'mot-de-passe-du-lien-frere');

    expect(sibling.status).toBe(400);
    expect(await sibling.json()).toMatchObject({ code: 'INVALID_TOKEN' });
    expect((await signIn(authApp.app, 'mot-de-passe-du-lien-frere')).status).toBe(401);
    expect((await signIn(authApp.app, 'nouveau-mot-de-passe-solide')).status).toBe(200);
  });
});

describe.each(Object.entries(harnesses))(
  'Pré-détournement de compte — %s',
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

    it('retire le mot de passe posé par un tiers quand la victime prouve son adresse par lien magique', async () => {
      const intruderPassword = 'mot-de-passe-du-tiers';
      await signUp(authApp.app, {
        name: 'Usurpateur',
        email: ana.email,
        password: intruderPassword,
        callbackURL: '/',
      });
      await requestMagicLink(authApp.app);
      const victim = await openLink(authApp.app, magicLinkOf(authApp.emails));
      const jar = new CookieJar();
      jar.store(victim);

      const intruder = await signIn(authApp.app, intruderPassword);

      expect(intruder.status).toBe(401);
      expect(sessionCookie(intruder)).toBeUndefined();
      expect(await sessionEmail(authApp.app, jar.header())).toBe(ana.email);
    });

    it('retire le mot de passe posé par un tiers quand la victime ouvre le lien de vérification reçu', async () => {
      const intruderPassword = 'mot-de-passe-du-tiers';
      await signUp(authApp.app, {
        name: 'Usurpateur',
        email: ana.email,
        password: intruderPassword,
        callbackURL: '/',
      });
      const victim = await openLink(authApp.app, verificationLink(authApp.emails));
      const jar = new CookieJar();
      jar.store(victim);

      const intruder = await signIn(authApp.app, intruderPassword);

      expect(intruder.status).toBe(401);
      expect(sessionCookie(intruder)).toBeUndefined();
      expect(await sessionEmail(authApp.app, jar.header())).toBe(ana.email);
    });

    it('garde le mot de passe de qui ouvre le lien dans le navigateur de son inscription', async () => {
      const browser = new CookieJar();
      browser.store(await signUp(authApp.app));
      const verified = await authApp.app.request(linkPath(verificationLink(authApp.emails)), {
        headers: { cookie: browser.header() },
      });
      browser.store(verified);

      const res = await signIn(authApp.app, ana.password);

      expect(res.status).toBe(200);
      expect(await sessionEmail(authApp.app, browser.header())).toBe(ana.email);
    });

    it('ne prend pas pour preuve l’inscription du même navigateur sous une autre adresse', async () => {
      const intruderPassword = 'mot-de-passe-du-tiers';
      const browser = new CookieJar();
      browser.store(
        await signUp(authApp.app, {
          name: 'Bob',
          email: 'bob@famille.example',
          password: 'mot-de-passe-de-bob',
          callbackURL: '/',
        }),
      );
      await signUp(authApp.app, {
        name: 'Usurpateur',
        email: ana.email,
        password: intruderPassword,
        callbackURL: '/',
      });
      await authApp.app.request(
        linkPath(linkSentTo(authApp.emails, ana.email, '/api/auth/verify-email')),
        { headers: { cookie: browser.header() } },
      );

      expect((await signIn(authApp.app, intruderPassword)).status).toBe(401);
    });

    it('ne prend pas pour preuve une seconde inscription de la victime sous sa propre adresse', async () => {
      const intruderPassword = 'mot-de-passe-du-tiers';
      await signUp(authApp.app, {
        name: 'Usurpateur',
        email: ana.email,
        password: intruderPassword,
        callbackURL: '/',
      });
      const victimBrowser = new CookieJar();
      victimBrowser.store(await signUp(authApp.app));
      await authApp.app.request(
        linkPath(linkSentTo(authApp.emails, ana.email, '/api/auth/verify-email')),
        { headers: { cookie: victimBrowser.header() } },
      );

      expect((await signIn(authApp.app, intruderPassword)).status).toBe(401);
    });

    it('pose la preuve d’inscription dans un cookie HttpOnly limité aux routes d’authentification', async () => {
      const res = await signUp(authApp.app);

      const proof = setCookies(res).find(({ name }) => name === 'rf.sign_up_browser');
      assert(proof, 'aucun cookie de preuve d’inscription');
      expect(proof.value).not.toContain(ana.email);
      expect([...proof.attributes]).toEqual(
        expect.arrayContaining(['httponly', 'samesite=lax', 'path=/api/auth']),
      );
    });
  },
);

const signInWithGoogle = (app: AuthApp['app'], callbackURL = '/') =>
  postJson(app, '/api/auth/sign-in/social', { provider: 'google', callbackURL });

describe('Connexion Google', () => {
  let outboundFetch: MockInstance<typeof fetch>;

  beforeEach(() => {
    outboundFetch = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('aucun appel réseau sortant en test'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renvoie l’URL d’autorisation Google avec le retour sur l’origine publique, sans appel réseau', async () => {
    const { app } = buildAuthApp({ kind: 'memory' }, PRODUCTION, { google: GOOGLE });

    const res = await signInWithGoogle(app);

    expect(res.status).toBe(200);
    const url = authorizationUrlOf(await res.json());
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('client_id')).toBe(GOOGLE.clientId);
    expect(url.searchParams.get('redirect_uri')).toBe(
      `${PRODUCTION.origin}/api/auth/callback/google`,
    );
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('state')).toMatch(/^\S{16,}$/);
    expect(url.href).not.toContain(GOOGLE.clientSecret);
    expect(outboundFetch).not.toHaveBeenCalled();
  });

  it('refuse 403 INVALID_CALLBACK_URL un retour Google vers une origine étrangère', async () => {
    const { app } = buildAuthApp({ kind: 'memory' }, PRODUCTION, { google: GOOGLE });

    const res = await signInWithGoogle(app, 'https://evil.example');

    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'INVALID_CALLBACK_URL' });
    expect(outboundFetch).not.toHaveBeenCalled();
  });

  it('répond 404 PROVIDER_NOT_FOUND, jamais 500, quand Google n’est pas configuré', async () => {
    const { app } = buildAuthApp({ kind: 'memory' }, PRODUCTION);

    const res = await signInWithGoogle(app);

    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: 'PROVIDER_NOT_FOUND' });
    expect(outboundFetch).not.toHaveBeenCalled();
  });
});

const RESEND_API_KEY = 're_cle_factice_0123456789abcdef';

function resendDown() {
  const requests: Request[] = [];
  const fetch: typeof globalThis.fetch = (input, init) => {
    requests.push(new Request(input, init));
    return Promise.resolve(
      Response.json(
        { name: 'internal_server_error', message: 'Resend indisponible' },
        { status: 500 },
      ),
    );
  };
  return {
    requests,
    sender: createResendEmailSender({
      apiKey: RESEND_API_KEY,
      from: 'RecetteFlix <noreply@recette.example>',
      fetch,
    }),
  };
}

describe('Fournisseur d’email en panne', () => {
  it('signale l’échec d’une demande de lien magique sans détail interne ni clé', async () => {
    const resend = resendDown();
    const { app } = buildAuthApp({ kind: 'memory' }, LOCAL, { emailSender: resend.sender });

    const res = await requestMagicLink(app);

    expect(resend.requests).toHaveLength(1);
    expect(res.ok).toBe(false);
    expect(res.status).toBeGreaterThanOrEqual(500);
    const body = await res.text();
    expect(body).not.toContain(RESEND_API_KEY);
    expect(body).not.toContain('Resend indisponible');
    expect(body).not.toMatch(/\bat \S+:\d+/);
    expect(sessionCookie(res)).toBeUndefined();
  });

  it('répond pareil à une demande de réinitialisation, compte existant ou non', async () => {
    const resend = resendDown();
    const { app } = buildAuthApp({ kind: 'memory' }, LOCAL, { emailSender: resend.sender });
    await signUp(app);

    const known = await requestPasswordReset(app, ana.email);
    const unknown = await requestPasswordReset(app, 'inconnu@famille.example');

    expect(resend.requests).toHaveLength(2);
    expect(known.status).toBe(unknown.status);
    expect(await known.text()).toBe(await unknown.text());
  });
});
