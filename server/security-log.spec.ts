import { drizzle } from 'drizzle-orm/pglite';
import { Hono } from 'hono';
import { afterEach, assert, describe, expect, expectTypeOf, it, vi } from 'vitest';
import { z } from 'zod';
import { createAuth } from './auth/auth.js';
import { isSecondFactorRefusal } from './auth/second-factor-policy.js';
import * as schema from './db/schema.js';
import { createInMemoryRateLimiter, systemClock } from './rate-limit.js';
import {
  securityAudit,
  type AdminAuditEvent,
  type CspViolationEvent,
  type ModerationAuditEvent,
  type SecurityEvent,
  type SecurityLog,
} from './security-log.js';
import { CookieJar } from './testing/cookies.js';
import {
  GOOGLE,
  signedGoogleIdToken,
  stubGoogleCertsEndpoint,
  stubGoogleTokenEndpoint,
} from './testing/google.js';
import { RecordingEmailSender } from './testing/recording-email-sender.js';
import { RecordingSecurityLog } from './testing/recording-security-log.js';
import {
  aTestUser,
  browserRequest,
  openMagicLinkSession,
  openSession,
  type TestSession,
  type TestUser,
} from './testing/session.js';
import { buildTestApp, TEST_ORIGIN, type TestApp } from './testing/test-app.js';
import { totpCodeFor } from './testing/totp.js';
import { migratedPglite } from './testing/pglite.js';

const SECURITY_ACTIONS = [
  'password-change',
  'password-set',
  'email-change-request',
  'two-factor-enable',
  'two-factor-disable',
  'backup-codes-regenerate',
  'second-factor-verify',
  'session-revoke',
  'other-sessions-revoke',
  'all-sessions-revoke',
  'login-method-link',
  'login-method-unlink',
  'account-delete',
  'passwordless-sign-in',
] as const;

expectTypeOf<
  Exclude<SecurityEvent, AdminAuditEvent | ModerationAuditEvent | CspViolationEvent>['action']
>().toEqualTypeOf<(typeof SECURITY_ACTIONS)[number]>();
expectTypeOf<ModerationAuditEvent['action']>().toEqualTypeOf<
  | 'admin-recipe-hide'
  | 'admin-recipe-restore'
  | 'admin-recipe-delete'
  | 'admin-recipe-edit'
  | 'admin-comment-hide'
  | 'admin-comment-restore'
  | 'admin-comment-delete'
  | 'admin-hidden-list'
>();
expectTypeOf<SecurityEvent['outcome']>().toEqualTypeOf<'succeeded' | 'refused'>();

const SecurityEventSchema = z.strictObject({
  action: z.enum(SECURITY_ACTIONS),
  outcome: z.enum(['succeeded', 'refused']),
  userId: z.string().min(1).optional(),
});

const NEW_PASSWORD = 'pates-au-pistou-du-dimanche';
const CLIENT_IP = '203.0.113.7';
const USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) JournalDeTest/1.0';
const ANA_GOOGLE = { sub: '109876543210', email: aTestUser().email };

const TotpEnableSchema = z.object({
  totpURI: z.string().startsWith('otpauth://totp/'),
  backupCodes: z.array(z.string().min(1)).min(1),
});
const BackupCodesSchema = z.object({ backupCodes: z.array(z.string().min(1)).min(1) });
const LinkedAccountsSchema = z.array(z.object({ id: z.string(), providerId: z.string() }));
const SessionRowsSchema = z.array(z.object({ id: z.string(), current: z.boolean() }));
const AuthorizationSchema = z.object({ url: z.url() });

/** Événements enregistrés après l'appel, validés contre le schéma strict du journal. */
function journalAfter(log: RecordingSecurityLog): () => readonly SecurityEvent[] {
  const start = log.events.length;
  return () => {
    const events = log.events.slice(start);
    z.array(SecurityEventSchema).parse(events);
    return events;
  };
}

const json = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

interface Browser {
  readonly userId: string;
  readonly send: (path: string, init?: RequestInit) => Promise<Response>;
  readonly post: (path: string, body: unknown) => Promise<Response>;
}

/** Garde les cookies reposés par Better Auth (activation 2FA, liaison) comme un navigateur. */
function browserOf({ app }: TestApp, session: TestSession): Browser {
  const jar = new CookieJar();
  for (const pair of session.cookie.split('; ')) {
    jar.store(new Response(null, { headers: [['set-cookie', pair]] }));
  }
  const send = async (path: string, init: RequestInit = {}) => {
    const res = await app.request(path, browserRequest(init, { cookie: jar.header() }));
    jar.store(res);
    return res;
  };
  return { userId: session.userId, send, post: (path, body) => send(path, json(body)) };
}

async function startTwoFactor(browser: Browser): Promise<z.output<typeof TotpEnableSchema>> {
  const res = await browser.post('/api/auth/two-factor/enable', {
    password: aTestUser().password,
  });
  assert(res.status === 200, `activation refusée (${String(res.status)})`);
  return TotpEnableSchema.parse(await res.json());
}

async function enableTwoFactor(browser: Browser): Promise<z.output<typeof TotpEnableSchema>> {
  const started = await startTwoFactor(browser);
  const res = await browser.post('/api/auth/two-factor/verify-totp', {
    code: totpCodeFor(started.totpURI),
  });
  assert(res.status === 200, `confirmation refusée (${String(res.status)})`);
  return started;
}

/** Connexion par mot de passe d'un navigateur neuf : le défi du second facteur vit dans son cookie. */
async function secondFactorChallenge({ app }: TestApp) {
  const jar = new CookieJar();
  const { email, password } = aTestUser();
  const signIn = await app.request(
    '/api/auth/sign-in/email',
    browserRequest(json({ email, password })),
  );
  assert(signIn.status === 200, `connexion refusée (${String(signIn.status)})`);
  jar.store(signIn);
  return (path: string, code: string) =>
    app.request(path, browserRequest(json({ code }), { cookie: jar.header() }));
}

function wrongTotpOf(totpURI: string): string {
  const valid = new Set([-1, 0, 1].map((step) => totpCodeFor(totpURI, Date.now() + step * 30_000)));
  const wrong = ['000000', '111111', '222222'].find((code) => !valid.has(code));
  assert(wrong, 'aucun code faux disponible');
  return wrong;
}

async function otherSessionId(testApp: TestApp, browser: Browser): Promise<string> {
  const { email, password } = aTestUser();
  const signIn = await testApp.app.request('/api/auth/sign-in/email', json({ email, password }));
  assert(signIn.status === 200, `seconde connexion refusée (${String(signIn.status)})`);
  const rows = SessionRowsSchema.parse(await (await browser.send('/api/me/sessions')).json());
  const other = rows.find((row) => !row.current);
  assert(other, 'aucune autre session listée');
  return other.id;
}

async function accountIdOf(browser: Browser, providerId: string): Promise<string> {
  const accounts = LinkedAccountsSchema.parse(
    await (await browser.send('/api/auth/list-accounts')).json(),
  );
  const match = accounts.find((account) => account.providerId === providerId);
  assert(match, `aucune ligne ${providerId}`);
  return match.id;
}

const requestGoogleLink = (browser: Browser) =>
  browser.post('/api/auth/link-social', {
    provider: 'google',
    callbackURL: '/compte/securite',
    disableRedirect: true,
  });

async function linkGoogle(browser: Browser): Promise<void> {
  const fetchSpy = stubGoogleTokenEndpoint(ANA_GOOGLE);
  try {
    const res = await requestGoogleLink(browser);
    assert(res.status === 200, `liaison refusée (${String(res.status)})`);
    const state = new URL(AuthorizationSchema.parse(await res.json()).url).searchParams.get(
      'state',
    );
    assert(state, 'aucun state dans l’URL d’autorisation');
    await browser.send(
      `/api/auth/callback/google?code=code-factice&state=${encodeURIComponent(state)}`,
    );
  } finally {
    fetchSpy.mockRestore();
  }
}

function magicLinkTo({ emails }: TestApp, to: string): URL {
  const email = emails.sent.filter((message) => message.to === to).at(-1);
  assert(email, `aucun email envoyé à ${to}`);
  const match = /https?:\/\/\S+\/api\/auth\/magic-link\/verify\?\S+/.exec(email.text);
  assert(match, 'aucun lien magique dans le texte de l’email');
  return new URL(match[0]);
}

function verificationLinkTo({ emails }: TestApp, to: string): URL {
  const email = emails.sent.filter((message) => message.to === to).at(-1);
  assert(email, `aucun email envoyé à ${to}`);
  const match = /https?:\/\/\S+\/api\/auth\/verify-email\?\S+/.exec(email.text);
  assert(match, 'aucun lien de vérification dans le texte de l’email');
  return new URL(match[0]);
}

/** Jeton porté par le cookie de session, avant la signature. */
function sessionTokenOf(cookie: string): string {
  const signed = /session_token=([^;]+)/.exec(cookie)?.[1];
  assert(signed, 'aucun jeton de session dans le cookie');
  const [token] = decodeURIComponent(signed).split('.');
  assert(token, 'jeton de session vide');
  return token;
}

async function signInElsewhere({ app }: TestApp): Promise<string> {
  const { email, password } = aTestUser();
  const jar = new CookieJar();
  const res = await app.request('/api/auth/sign-in/email', json({ email, password }));
  assert(res.status === 200, `seconde connexion refusée (${String(res.status)})`);
  jar.store(res);
  return jar.header();
}

async function openSignedIn(testApp: TestApp, user?: TestUser): Promise<Browser> {
  return browserOf(testApp, await openSession(testApp, user));
}

/** Fenêtre de limitation calée sur l'horloge : figée, une minute ne bascule pas pendant le test. */
const frozenClock = () => {
  const now = Date.now();
  return { now: () => now };
};

describe('Journal de sécurité', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('mot de passe', () => {
    it('trace le changement réussi du mot de passe du compte connecté', async () => {
      const testApp = buildTestApp();
      const ana = await openSignedIn(testApp);
      const journal = journalAfter(testApp.securityLog);

      const res = await ana.post('/api/auth/change-password', {
        currentPassword: aTestUser().password,
        newPassword: NEW_PASSWORD,
      });

      expect(res.status).toBe(200);
      expect(journal()).toStrictEqual([
        { action: 'password-change', outcome: 'succeeded', userId: ana.userId },
      ]);
    });

    it('trace le refus d’un mot de passe actuel faux', async () => {
      const testApp = buildTestApp();
      const ana = await openSignedIn(testApp);
      const journal = journalAfter(testApp.securityLog);

      const res = await ana.post('/api/auth/change-password', {
        currentPassword: 'pas-le-bon-mot-de-passe',
        newPassword: NEW_PASSWORD,
      });

      expect(res.status).toBe(400);
      expect(journal()).toStrictEqual([
        { action: 'password-change', outcome: 'refused', userId: ana.userId },
      ]);
    });

    it('trace le refus 429 d’un changement au-delà du budget de l’adresse IP', async () => {
      const testApp = buildTestApp({ clock: frozenClock() });
      const ana = await openSession(testApp);
      const attempt = () =>
        ana.request(
          '/api/auth/change-password',
          json(
            { currentPassword: 'pas-le-bon-mot-de-passe', newPassword: NEW_PASSWORD },
            { 'x-forwarded-for': CLIENT_IP },
          ),
        );
      for (let n = 0; n < 10; n += 1) await attempt();
      const journal = journalAfter(testApp.securityLog);

      const res = await attempt();

      expect(res.status).toBe(429);
      expect(journal()).toStrictEqual([
        { action: 'password-change', outcome: 'refused', userId: ana.userId },
      ]);
    });

    it('trace le refus 403 d’un changement venu d’une origine étrangère', async () => {
      const testApp = buildTestApp();
      const ana = await openSession(testApp);
      const journal = journalAfter(testApp.securityLog);

      const res = await testApp.app.request(
        '/api/auth/change-password',
        browserRequest(json({ currentPassword: aTestUser().password, newPassword: NEW_PASSWORD }), {
          cookie: ana.cookie,
          origin: 'https://evil.example',
        }),
      );

      expect(res.status).toBe(403);
      expect(journal()).toStrictEqual([
        { action: 'password-change', outcome: 'refused', userId: ana.userId },
      ]);
    });

    it('trace la définition d’un mot de passe par un compte qui n’en avait pas', async () => {
      const testApp = buildTestApp();
      const ana = browserOf(testApp, await openMagicLinkSession(testApp));
      const journal = journalAfter(testApp.securityLog);

      const res = await ana.post('/api/me/password', { newPassword: NEW_PASSWORD });

      expect(res.status).toBe(204);
      expect(journal()).toStrictEqual([
        { action: 'password-set', outcome: 'succeeded', userId: ana.userId },
      ]);
    });

    it('trace le refus de définir un mot de passe déjà défini', async () => {
      const testApp = buildTestApp();
      const ana = await openSignedIn(testApp);
      const journal = journalAfter(testApp.securityLog);

      const res = await ana.post('/api/me/password', { newPassword: NEW_PASSWORD });

      expect(res.status).toBe(400);
      expect(journal()).toStrictEqual([
        { action: 'password-set', outcome: 'refused', userId: ana.userId },
      ]);
    });
  });

  describe('adresse email', () => {
    it('trace la demande de changement d’adresse', async () => {
      const testApp = buildTestApp();
      const ana = await openSignedIn(testApp);
      const journal = journalAfter(testApp.securityLog);

      const res = await ana.post('/api/auth/change-email', {
        newEmail: 'ana.nouvelle@famille.example',
        callbackURL: '/compte/securite',
      });

      expect(res.status).toBe(200);
      expect(journal()).toStrictEqual([
        { action: 'email-change-request', outcome: 'succeeded', userId: ana.userId },
      ]);
    });

    it('trace sans identifiant le refus 401 d’une demande anonyme', async () => {
      const testApp = buildTestApp();
      const journal = journalAfter(testApp.securityLog);

      const res = await testApp.app.request(
        '/api/auth/change-email',
        browserRequest(
          json({ newEmail: 'ana.nouvelle@famille.example', callbackURL: '/compte/securite' }),
        ),
      );

      expect(res.status).toBe(401);
      expect(journal()).toStrictEqual([{ action: 'email-change-request', outcome: 'refused' }]);
    });
  });

  describe('double authentification', () => {
    it('trace le démarrage de l’activation', async () => {
      const testApp = buildTestApp();
      const ana = await openSignedIn(testApp);
      const journal = journalAfter(testApp.securityLog);

      await startTwoFactor(ana);

      expect(journal()).toStrictEqual([
        { action: 'two-factor-enable', outcome: 'succeeded', userId: ana.userId },
      ]);
    });

    it('trace le refus de l’activation avec un mot de passe faux', async () => {
      const testApp = buildTestApp();
      const ana = await openSignedIn(testApp);
      const journal = journalAfter(testApp.securityLog);

      const res = await ana.post('/api/auth/two-factor/enable', {
        password: 'pas-le-bon-mot-de-passe',
      });

      expect(res.status).toBe(400);
      expect(journal()).toStrictEqual([
        { action: 'two-factor-enable', outcome: 'refused', userId: ana.userId },
      ]);
    });

    it('trace la confirmation de l’activation par le premier code', async () => {
      const testApp = buildTestApp();
      const ana = await openSignedIn(testApp);
      const { totpURI } = await startTwoFactor(ana);
      const journal = journalAfter(testApp.securityLog);

      const res = await ana.post('/api/auth/two-factor/verify-totp', {
        code: totpCodeFor(totpURI),
      });

      expect(res.status).toBe(200);
      expect(journal()).toStrictEqual([
        { action: 'second-factor-verify', outcome: 'succeeded', userId: ana.userId },
      ]);
    });

    it.each([
      ['du code de l’application', '/api/auth/two-factor/verify-totp'],
      ['du code de secours', '/api/auth/two-factor/verify-backup-code'],
    ])('trace sans identifiant l’échec %s à la connexion', async (_cas, path) => {
      const testApp = buildTestApp();
      const { totpURI } = await enableTwoFactor(await openSignedIn(testApp));
      const verify = await secondFactorChallenge(testApp);
      const journal = journalAfter(testApp.securityLog);

      const res = await verify(path, wrongTotpOf(totpURI));

      expect(res.status).toBe(401);
      expect(journal()).toStrictEqual([{ action: 'second-factor-verify', outcome: 'refused' }]);
    });

    it('trace sans identifiant le second facteur accepté à la connexion', async () => {
      const testApp = buildTestApp();
      const { totpURI } = await enableTwoFactor(await openSignedIn(testApp));
      const verify = await secondFactorChallenge(testApp);
      const journal = journalAfter(testApp.securityLog);

      const res = await verify(
        '/api/auth/two-factor/verify-totp',
        totpCodeFor(totpURI, Date.now() + 30_000),
      );

      expect(res.status).toBe(200);
      expect(journal()).toStrictEqual([{ action: 'second-factor-verify', outcome: 'succeeded' }]);
    });

    it.each([
      ['la désactivation', '/api/auth/two-factor/disable', 'two-factor-disable'],
      [
        'la régénération des codes de secours',
        '/api/auth/two-factor/generate-backup-codes',
        'backup-codes-regenerate',
      ],
    ] as const)('trace %s', async (_cas, path, action) => {
      const testApp = buildTestApp();
      const ana = await openSignedIn(testApp);
      await enableTwoFactor(ana);
      const journal = journalAfter(testApp.securityLog);

      const res = await ana.post(path, { password: aTestUser().password });

      expect(res.status).toBe(200);
      expect(journal()).toStrictEqual([{ action, outcome: 'succeeded', userId: ana.userId }]);
    });

    it.each([
      ['la désactivation', '/api/auth/two-factor/disable', 'two-factor-disable'],
      [
        'la régénération des codes de secours',
        '/api/auth/two-factor/generate-backup-codes',
        'backup-codes-regenerate',
      ],
    ] as const)('trace le refus de %s avec un mot de passe faux', async (_cas, path, action) => {
      const testApp = buildTestApp();
      const ana = await openSignedIn(testApp);
      await enableTwoFactor(ana);
      const journal = journalAfter(testApp.securityLog);

      const res = await ana.post(path, { password: 'pas-le-bon-mot-de-passe' });

      expect(res.status).toBe(400);
      expect(journal()).toStrictEqual([{ action, outcome: 'refused', userId: ana.userId }]);
    });

    it('trace sans identifiant le code de secours accepté à la connexion', async () => {
      const testApp = buildTestApp();
      const { backupCodes } = await enableTwoFactor(await openSignedIn(testApp));
      const [code] = backupCodes;
      assert(code, 'aucun code de secours');
      const verify = await secondFactorChallenge(testApp);
      const journal = journalAfter(testApp.securityLog);

      const res = await verify('/api/auth/two-factor/verify-backup-code', code);

      expect(res.status).toBe(200);
      expect(journal()).toStrictEqual([{ action: 'second-factor-verify', outcome: 'succeeded' }]);
    });
  });

  describe('connexion sans mot de passe d’un compte protégé par la 2FA', () => {
    it('trace le refus du lien magique sous l’identifiant du compte refusé', async () => {
      const testApp = buildTestApp();
      const ana = await openSignedIn(testApp);
      await enableTwoFactor(ana);
      const requested = await testApp.app.request(
        '/api/auth/sign-in/magic-link',
        json({ email: aTestUser().email, callbackURL: '/' }),
      );
      assert(requested.status === 200, `lien magique refusé (${String(requested.status)})`);
      const link = magicLinkTo(testApp, aTestUser().email);
      const journal = journalAfter(testApp.securityLog);

      const res = await testApp.app.request(link.pathname + link.search);

      expect(res.status).toBe(302);
      expect(journal()).toStrictEqual([
        { action: 'passwordless-sign-in', outcome: 'refused', userId: ana.userId },
      ]);
    });

    it('trace le refus 403 de la connexion Google par jeton d’identité', async () => {
      const testApp = buildTestApp({}, { google: GOOGLE });
      const ana = await openSignedIn(testApp);
      await linkGoogle(ana);
      await enableTwoFactor(ana);
      stubGoogleCertsEndpoint();
      const journal = journalAfter(testApp.securityLog);

      const res = await testApp.app.request(
        '/api/auth/sign-in/social',
        browserRequest(
          json({
            provider: 'google',
            idToken: { token: signedGoogleIdToken(ANA_GOOGLE) },
            callbackURL: '/',
          }),
        ),
      );

      expect(res.status).toBe(403);
      expect(journal()).toStrictEqual([
        { action: 'passwordless-sign-in', outcome: 'refused', userId: ana.userId },
      ]);
    });

    it('trace le refus du retour de Google', async () => {
      const testApp = buildTestApp({}, { google: GOOGLE });
      const ana = await openSignedIn(testApp);
      await linkGoogle(ana);
      await enableTwoFactor(ana);
      const jar = new CookieJar();
      const start = await testApp.app.request(
        '/api/auth/sign-in/social',
        browserRequest(json({ provider: 'google', callbackURL: '/', disableRedirect: true })),
      );
      assert(start.status === 200, `connexion Google refusée (${String(start.status)})`);
      jar.store(start);
      const state = new URL(AuthorizationSchema.parse(await start.json()).url).searchParams.get(
        'state',
      );
      assert(state, 'aucun state dans l’URL d’autorisation');
      stubGoogleTokenEndpoint(ANA_GOOGLE);
      const journal = journalAfter(testApp.securityLog);

      const res = await testApp.app.request(
        `/api/auth/callback/google?code=code-factice&state=${encodeURIComponent(state)}`,
        { headers: { cookie: jar.header() } },
      );

      expect(res.status).toBe(302);
      expect(journal()).toStrictEqual([
        { action: 'passwordless-sign-in', outcome: 'refused', userId: ana.userId },
      ]);
    });

    it('trace le refus de la session ouverte par la vérification de l’adresse', async () => {
      const client = await migratedPglite();
      try {
        const db = drizzle({ client, schema });
        const testApp = buildTestApp({}, { database: { kind: 'drizzle', db } });
        const ana = await openSignedIn(testApp);
        await enableTwoFactor(ana);
        await client.query('UPDATE users SET email_verified = FALSE WHERE email = $1', [
          aTestUser().email,
        ]);
        const resend = await testApp.app.request(
          '/api/auth/send-verification-email',
          json({ email: aTestUser().email, callbackURL: '/' }),
        );
        assert(resend.status === 200, `renvoi refusé (${String(resend.status)})`);
        const link = verificationLinkTo(testApp, aTestUser().email);
        const journal = journalAfter(testApp.securityLog);

        const res = await testApp.app.request(link.pathname + link.search);

        expect(res.status).toBe(302);
        expect(journal()).toStrictEqual([
          { action: 'passwordless-sign-in', outcome: 'refused', userId: ana.userId },
        ]);
      } finally {
        await client.close();
      }
    });

    it('ne trace pas un 403 de connexion Google qui n’est pas un refus de la 2FA', async () => {
      const testApp = buildTestApp({}, { google: GOOGLE });
      const journal = journalAfter(testApp.securityLog);

      const res = await testApp.app.request(
        '/api/auth/sign-in/social',
        browserRequest(
          json({
            provider: 'google',
            callbackURL: 'https://evil.example/',
            disableRedirect: true,
          }),
        ),
      );

      expect(res.status).toBe(403);
      expect(journal()).toStrictEqual([]);
    });
  });

  describe('appareils connectés', () => {
    it('trace la déconnexion d’un autre appareil', async () => {
      const testApp = buildTestApp();
      const ana = await openSignedIn(testApp);
      const other = await otherSessionId(testApp, ana);
      const journal = journalAfter(testApp.securityLog);

      const res = await ana.send(`/api/me/sessions/${other}`, { method: 'DELETE' });

      expect(res.status).toBe(204);
      expect(journal()).toStrictEqual([
        { action: 'session-revoke', outcome: 'succeeded', userId: ana.userId },
      ]);
    });

    it('trace le refus 409 de déconnecter l’appareil utilisé', async () => {
      const testApp = buildTestApp();
      const ana = await openSignedIn(testApp);
      const rows = SessionRowsSchema.parse(await (await ana.send('/api/me/sessions')).json());
      const current = rows.find((row) => row.current);
      assert(current, 'aucune session courante');
      const journal = journalAfter(testApp.securityLog);

      const res = await ana.send(`/api/me/sessions/${current.id}`, { method: 'DELETE' });

      expect(res.status).toBe(409);
      expect(journal()).toStrictEqual([
        { action: 'session-revoke', outcome: 'refused', userId: ana.userId },
      ]);
    });

    it('trace la déconnexion de tous les autres appareils', async () => {
      const testApp = buildTestApp();
      const ana = await openSignedIn(testApp);
      await otherSessionId(testApp, ana);
      const journal = journalAfter(testApp.securityLog);

      const res = await ana.post('/api/auth/revoke-other-sessions', {});

      expect(res.status).toBe(200);
      expect(journal()).toStrictEqual([
        { action: 'other-sessions-revoke', outcome: 'succeeded', userId: ana.userId },
      ]);
    });

    it('trace sans identifiant le refus 401 d’une déconnexion anonyme', async () => {
      const testApp = buildTestApp();
      const journal = journalAfter(testApp.securityLog);

      const res = await testApp.app.request(
        '/api/auth/revoke-other-sessions',
        browserRequest(json({})),
      );

      expect(res.status).toBe(401);
      expect(journal()).toStrictEqual([{ action: 'other-sessions-revoke', outcome: 'refused' }]);
    });
  });

  describe('révocations natives de Better Auth', () => {
    it('trace la déconnexion d’un appareil désigné par son jeton', async () => {
      const testApp = buildTestApp();
      const ana = await openSignedIn(testApp);
      const token = sessionTokenOf(await signInElsewhere(testApp));
      const journal = journalAfter(testApp.securityLog);

      const res = await ana.post('/api/auth/revoke-session', { token });

      expect(res.status).toBe(200);
      expect(journal()).toStrictEqual([
        { action: 'session-revoke', outcome: 'succeeded', userId: ana.userId },
      ]);
    });

    it('trace la déconnexion de tous les appareils', async () => {
      const testApp = buildTestApp();
      const ana = await openSignedIn(testApp);
      await signInElsewhere(testApp);
      const journal = journalAfter(testApp.securityLog);

      const res = await ana.post('/api/auth/revoke-sessions', {});

      expect(res.status).toBe(200);
      expect(journal()).toStrictEqual([
        { action: 'all-sessions-revoke', outcome: 'succeeded', userId: ana.userId },
      ]);
    });

    it.each([
      [
        'un appareil désigné',
        '/api/auth/revoke-session',
        { token: 'jeton-inconnu' },
        'session-revoke',
        true,
      ],
      // Le 1er appel révoque aussi la session courante : le 61ᵉ arrive sans session, donc sans userId.
      ['tous les appareils', '/api/auth/revoke-sessions', {}, 'all-sessions-revoke', false],
    ] as const)(
      'trace le refus 429 de déconnecter %s au-delà du budget d’écriture',
      async (_cas, path, body, action, stillSignedIn) => {
        const testApp = buildTestApp({ clock: frozenClock() });
        const ana = await openSession(testApp);
        const attempt = () => ana.request(path, json(body, { 'x-forwarded-for': CLIENT_IP }));
        for (let n = 0; n < 60; n += 1) await attempt();
        const journal = journalAfter(testApp.securityLog);

        const res = await attempt();

        expect(res.status).toBe(429);
        expect(journal()).toStrictEqual([
          stillSignedIn
            ? { action, outcome: 'refused', userId: ana.userId }
            : { action, outcome: 'refused' },
        ]);
      },
    );
  });

  describe('méthodes de connexion', () => {
    it('trace la demande de liaison de Google', async () => {
      const testApp = buildTestApp({}, { google: GOOGLE });
      const ana = await openSignedIn(testApp);
      const journal = journalAfter(testApp.securityLog);

      const res = await requestGoogleLink(ana);

      expect(res.status).toBe(200);
      expect(journal()).toStrictEqual([
        { action: 'login-method-link', outcome: 'succeeded', userId: ana.userId },
      ]);
    });

    it('trace la déliaison de Google quand le mot de passe reste', async () => {
      const testApp = buildTestApp({}, { google: GOOGLE });
      const ana = await openSignedIn(testApp);
      await linkGoogle(ana);
      const google = await accountIdOf(ana, 'google');
      const journal = journalAfter(testApp.securityLog);

      const res = await ana.post('/api/auth/unlink-account', { accountId: google });

      expect(res.status).toBe(200);
      expect(journal()).toStrictEqual([
        { action: 'login-method-unlink', outcome: 'succeeded', userId: ana.userId },
      ]);
    });

    it('trace le refus 400 de délier la dernière méthode de connexion', async () => {
      const testApp = buildTestApp();
      const ana = await openSignedIn(testApp);
      const credential = await accountIdOf(ana, 'credential');
      const journal = journalAfter(testApp.securityLog);

      const res = await ana.post('/api/auth/unlink-account', { accountId: credential });

      expect(res.status).toBe(400);
      expect(journal()).toStrictEqual([
        { action: 'login-method-unlink', outcome: 'refused', userId: ana.userId },
      ]);
    });

    it('trace le refus 409 de délier le mot de passe d’un compte protégé par la 2FA', async () => {
      const testApp = buildTestApp({}, { google: GOOGLE });
      const ana = await openSignedIn(testApp);
      await linkGoogle(ana);
      await enableTwoFactor(ana);
      const credential = await accountIdOf(ana, 'credential');
      const journal = journalAfter(testApp.securityLog);

      const res = await ana.post('/api/auth/unlink-account', { accountId: credential });

      expect(res.status).toBe(409);
      expect(journal()).toStrictEqual([
        { action: 'login-method-unlink', outcome: 'refused', userId: ana.userId },
      ]);
    });
  });

  describe('suppression du compte', () => {
    it('trace la suppression avec l’identifiant du compte supprimé', async () => {
      const testApp = buildTestApp();
      const ana = await openSignedIn(testApp);
      const journal = journalAfter(testApp.securityLog);

      const res = await ana.post('/api/auth/delete-user', { password: aTestUser().password });

      expect(res.status).toBe(200);
      expect(journal()).toStrictEqual([
        { action: 'account-delete', outcome: 'succeeded', userId: ana.userId },
      ]);
    });

    it.each([
      ['un mot de passe faux', { password: 'pas-le-bon-mot-de-passe' }],
      ['l’absence de mot de passe', {}],
    ])('trace le refus 400 de la suppression pour %s', async (_cas, body) => {
      const testApp = buildTestApp();
      const ana = await openSignedIn(testApp);
      const journal = journalAfter(testApp.securityLog);

      const res = await ana.post('/api/auth/delete-user', body);

      expect(res.status).toBe(400);
      expect(journal()).toStrictEqual([
        { action: 'account-delete', outcome: 'refused', userId: ana.userId },
      ]);
    });

    it('garde après la suppression les traces passées du compte, sous son identifiant', async () => {
      const testApp = buildTestApp();
      const ana = await openSignedIn(testApp);
      const journal = journalAfter(testApp.securityLog);
      await ana.post('/api/auth/change-password', {
        currentPassword: 'pas-le-bon-mot-de-passe',
        newPassword: NEW_PASSWORD,
      });

      const res = await ana.post('/api/auth/delete-user', { password: aTestUser().password });

      expect(res.status).toBe(200);
      expect(journal()).toStrictEqual([
        { action: 'password-change', outcome: 'refused', userId: ana.userId },
        { action: 'account-delete', outcome: 'succeeded', userId: ana.userId },
      ]);
    });
  });

  it('ne trace ni l’email, ni le nom, ni l’IP, ni l’user-agent, ni secret, ni corps', async () => {
    const testApp = buildTestApp();
    const user = aTestUser({ name: 'Ana Journal-Témoin' });
    const session = await openSession(testApp, user);
    const ana = browserOf(testApp, session);
    const sent = (path: string, body: unknown) =>
      ana.send(path, json(body, { 'x-forwarded-for': CLIENT_IP, 'user-agent': USER_AGENT }));
    const newEmail = 'ana.temoin.nouvelle@famille.example';
    const enabled = await sent('/api/auth/two-factor/enable', { password: user.password });
    const { totpURI, backupCodes } = TotpEnableSchema.parse(await enabled.json());
    const code = totpCodeFor(totpURI);
    await sent('/api/auth/two-factor/verify-totp', { code });
    const renewed = BackupCodesSchema.parse(
      await (
        await sent('/api/auth/two-factor/generate-backup-codes', { password: user.password })
      ).json(),
    );
    await sent('/api/auth/change-email', { newEmail, callbackURL: '/compte/securite' });
    await sent('/api/auth/change-password', {
      currentPassword: user.password,
      newPassword: NEW_PASSWORD,
    });
    await sent('/api/auth/delete-user', { password: NEW_PASSWORD });
    const sessionToken = /session_token=([^.;]+)/.exec(session.cookie)?.[1];
    assert(sessionToken, 'aucun jeton de session dans le cookie');

    const serialized = JSON.stringify(testApp.securityLog.events);

    expect(testApp.securityLog.events.map((event) => event.action)).toEqual([
      'two-factor-enable',
      'second-factor-verify',
      'backup-codes-regenerate',
      'email-change-request',
      'password-change',
      'account-delete',
    ]);
    const known = [
      user.email,
      user.name,
      newEmail,
      CLIENT_IP,
      USER_AGENT,
      user.password,
      NEW_PASSWORD,
      code,
      sessionToken,
      totpURI,
      ...backupCodes,
      ...renewed.backupCodes,
    ];
    expect(known.filter((value) => serialized.includes(value))).toEqual([]);
  });

  it('ne trace aucune requête non sensible', async () => {
    const testApp = buildTestApp();
    const journal = journalAfter(testApp.securityLog);
    const ana = browserOf(testApp, await openMagicLinkSession(testApp));
    await testApp.app.request('/api/recipes');
    const [demo] = z
      .array(z.object({ id: z.string() }))
      .parse(await (await ana.send('/api/recipes')).json());
    assert(demo, 'aucune recette de démonstration');
    await ana.send(`/api/me/favorites/${demo.id}`, { method: 'PUT' });
    await ana.send('/api/me/favorites');
    await ana.send(`/api/me/favorites/${demo.id}`, { method: 'DELETE' });
    await ana.post('/api/auth/update-user', { name: 'Ana Dupont' });
    await ana.send('/api/auth/get-session');
    await ana.send('/api/auth/list-accounts');
    await ana.send('/api/me/sessions');
    await ana.send('/api/me/recipes');

    const res = await ana.post('/api/auth/sign-out', {});

    expect(res.status).toBe(200);
    expect(journal()).toStrictEqual([]);
  });

  it('laisse aboutir l’action sensible quand le journal est indisponible, et le signale', async () => {
    const unavailable: SecurityLog = {
      record() {
        throw new Error('journal indisponible');
      },
    };
    const reported = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const testApp = buildTestApp({ securityLog: unavailable });
    const ana = await openSignedIn(testApp);

    const res = await ana.post('/api/auth/change-password', {
      currentPassword: aTestUser().password,
      newPassword: NEW_PASSWORD,
    });

    expect(res.status).toBe(200);
    const signIn = await testApp.app.request(
      '/api/auth/sign-in/email',
      json({ email: aTestUser().email, password: NEW_PASSWORD }),
    );
    expect(signIn.status).toBe(200);
    expect(reported).toHaveBeenCalledTimes(1);
  });
});

describe('Issue journalisée d’une réponse', () => {
  const auditedApp = (status: number) => {
    const log = new RecordingSecurityLog();
    const { audit } = securityAudit(
      createAuth({
        database: { kind: 'memory' },
        secret: 'test-secret-9f8e7d6c5b4a39281706f5e4d3c2b1a0',
        baseURL: TEST_ORIGIN,
        trustedOrigins: [TEST_ORIGIN],
        stage: 'local',
        emailSender: new RecordingEmailSender(),
        rateLimiter: createInMemoryRateLimiter(),
        clock: systemClock,
      }),
      log,
    );
    const app = new Hono().post('/action', audit('password-change'), () =>
      Promise.resolve(new Response(null, { status })),
    );
    return { app, log };
  };

  it.each([
    [200, [{ action: 'password-change', outcome: 'succeeded' }]],
    [204, [{ action: 'password-change', outcome: 'succeeded' }]],
    [299, [{ action: 'password-change', outcome: 'succeeded' }]],
    [300, []],
    [302, []],
    [399, []],
    [400, [{ action: 'password-change', outcome: 'refused' }]],
    [429, [{ action: 'password-change', outcome: 'refused' }]],
    [499, [{ action: 'password-change', outcome: 'refused' }]],
    [500, []],
    [503, []],
  ])('réponse %i → %j', async (status, expected) => {
    const { app, log } = auditedApp(status);

    const res = await app.request('/action', { method: 'POST' });

    expect(res.status).toBe(status);
    expect(log.events).toStrictEqual(expected);
  });
});

describe('Refus de la politique du second facteur reconnu dans une réponse', () => {
  const redirectTo = (location: string) =>
    new Response(null, { status: 302, headers: { location } });

  it.each([
    [
      'un renvoi vers la connexion par mot de passe',
      true,
      () => redirectTo('/connexion?error=second_factor_required'),
    ],
    [
      'le même renvoi en URL absolue',
      true,
      () => redirectTo(`${TEST_ORIGIN}/connexion?error=second_factor_required`),
    ],
    [
      'un 403 SECOND_FACTOR_REQUIRED',
      true,
      () => Response.json({ code: 'SECOND_FACTOR_REQUIRED' }, { status: 403 }),
    ],
    ['un renvoi d’un lien expiré', false, () => redirectTo('/?error=EXPIRED_TOKEN')],
    ['un renvoi sans cible', false, () => new Response(null, { status: 302 })],
    [
      'un 403 d’un autre code',
      false,
      () => Response.json({ code: 'INVALID_ORIGIN' }, { status: 403 }),
    ],
    ['un 403 sans corps JSON', false, () => new Response('Forbidden', { status: 403 })],
    [
      'un 401 SECOND_FACTOR_REQUIRED',
      false,
      () => Response.json({ code: 'SECOND_FACTOR_REQUIRED' }, { status: 401 }),
    ],
  ])('%s → %s', async (_cas, expected, response) => {
    expect(await isSecondFactorRefusal(response())).toBe(expected);
  });
});
