import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { CookieJar } from '../testing/cookies.js';
import { GOOGLE } from '../testing/google.js';
import { totpCodeFor } from '../testing/totp.js';
import {
  accountIdOf,
  ana,
  ANA_GOOGLE,
  type AuthApp,
  buildAuthApp,
  type DatabaseHarness,
  enableTwoFactor,
  fromBrowser,
  harnesses,
  linkGoogle,
  LOCAL,
  objectKeys,
  openSessionByMagicLink,
  postJson,
  providersOf,
  sessionUser,
  signInWithPassword,
  signUpAndVerify,
  tokenField,
  TWO_FACTOR_NOW,
  TwoFactorEnableBodySchema,
  unlinkAccount,
  verifySecondFactor,
  wrongTotpOf,
} from '../testing/auth-spec-harness.js';

const twoFactorCommand = (
  authApp: AuthApp,
  jar: CookieJar,
  command: 'enable' | 'disable' | 'generate-backup-codes',
  body: unknown,
  headers: Record<string, string> = {},
) =>
  postJson(authApp.app, `/api/auth/two-factor/${command}`, body, {
    ...fromBrowser(authApp, jar),
    ...headers,
  });

const twoFactorEnabledOf = async (authApp: AuthApp, jar: CookieJar): Promise<boolean> =>
  (await sessionUser(authApp, jar)).twoFactorEnabled;

const secretParamOf = (totpURI: string): string => {
  const secret = new URL(totpURI).searchParams.get('secret');
  assert(secret, 'aucun secret dans l’URI TOTP');
  return secret;
};

const BackupCodesBodySchema = z.object({ backupCodes: z.array(z.string().min(1)) });

describe.each(Object.entries(harnesses))(
  'Double authentification depuis l’espace personnel — %s',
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

    it('refuse 400 VALIDATION_ERROR une activation sans mot de passe, rien activé', async () => {
      const jar = await signUpAndVerify(authApp);

      const res = await twoFactorCommand(authApp, jar, 'enable', {});

      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
      expect(await twoFactorEnabledOf(authApp, jar)).toBe(false);
    });

    it.each(['pas-le-bon-mot-de-passe', ''])(
      'refuse 400 INVALID_PASSWORD une activation avec le mot de passe « %s », sans URI ni codes',
      async (password) => {
        const jar = await signUpAndVerify(authApp);

        const res = await twoFactorCommand(authApp, jar, 'enable', { password });

        expect(res.status).toBe(400);
        const body: unknown = await res.json();
        expect(body).toMatchObject({ code: 'INVALID_PASSWORD' });
        expect(objectKeys(body)).not.toContain('totpURI');
        expect(await twoFactorEnabledOf(authApp, jar)).toBe(false);
      },
    );

    it('refuse 400 INVALID_PASSWORD l’activation d’un compte sans mot de passe', async () => {
      const jar = await openSessionByMagicLink(authApp);

      const res = await twoFactorCommand(authApp, jar, 'enable', { password: ana.password });

      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: 'INVALID_PASSWORD' });
      expect(await twoFactorEnabledOf(authApp, jar)).toBe(false);
    });

    it('renvoie l’URI et dix codes de secours sans activer la 2FA avant le premier code', async () => {
      const jar = await signUpAndVerify(authApp);

      const res = await twoFactorCommand(authApp, jar, 'enable', { password: ana.password });

      expect(res.status).toBe(200);
      const body = TwoFactorEnableBodySchema.parse(await res.json());
      expect(body.totpURI).toMatch(/^otpauth:\/\/totp\/RecetteFlix:ana%40famille\.example\?/);
      expect(body.backupCodes).toHaveLength(10);
      jar.store(res);
      expect(await twoFactorEnabledOf(authApp, jar)).toBe(false);
      const { res: signIn } = await signInWithPassword(authApp);
      expect(await signIn.json()).not.toHaveProperty('twoFactorRedirect');
    });

    it('ne renvoie à l’activation que la méthode, l’URI et les codes de secours', async () => {
      const jar = await signUpAndVerify(authApp);

      const res = await twoFactorCommand(authApp, jar, 'enable', { password: ana.password });

      expect(objectKeys(await res.json())).toEqual(['backupCodes', 'method', 'totpURI']);
    });

    it('active la 2FA au premier code valide, sans exposer de jeton ni le secret', async () => {
      const jar = await signUpAndVerify(authApp);
      const enable = await twoFactorCommand(authApp, jar, 'enable', { password: ana.password });
      jar.store(enable);
      const { totpURI } = TwoFactorEnableBodySchema.parse(await enable.json());

      const res = await postJson(
        authApp.app,
        '/api/auth/two-factor/verify-totp',
        { code: totpCodeFor(totpURI) },
        fromBrowser(authApp, jar),
      );

      expect(res.status).toBe(200);
      const raw = await res.text();
      expect(tokenField(JSON.parse(raw))).toBeNull();
      expect(raw).not.toContain(secretParamOf(totpURI));
      jar.store(res);
      expect(await twoFactorEnabledOf(authApp, jar)).toBe(true);
    });

    it('refuse 401 INVALID_CODE un premier code faux, 2FA inactive et session conservée', async () => {
      const jar = await signUpAndVerify(authApp);
      const enable = await twoFactorCommand(authApp, jar, 'enable', { password: ana.password });
      jar.store(enable);
      const { totpURI } = TwoFactorEnableBodySchema.parse(await enable.json());

      const res = await postJson(
        authApp.app,
        '/api/auth/two-factor/verify-totp',
        { code: wrongTotpOf(totpURI) },
        fromBrowser(authApp, jar),
      );

      expect(res.status).toBe(401);
      expect(await res.json()).toMatchObject({ code: 'INVALID_CODE' });
      expect(await twoFactorEnabledOf(authApp, jar)).toBe(false);
    });

    it('refuse 400 VALIDATION_ERROR une désactivation sans mot de passe, 2FA conservée', async () => {
      const jar = await signUpAndVerify(authApp);
      await enableTwoFactor(authApp, jar);

      const res = await twoFactorCommand(authApp, jar, 'disable', {});

      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: 'VALIDATION_ERROR' });
      expect(await twoFactorEnabledOf(authApp, jar)).toBe(true);
    });

    it.each(['pas-le-bon-mot-de-passe', ''])(
      'refuse 400 INVALID_PASSWORD une désactivation avec le mot de passe « %s », 2FA conservée',
      async (password) => {
        const jar = await signUpAndVerify(authApp);
        await enableTwoFactor(authApp, jar);

        const res = await twoFactorCommand(authApp, jar, 'disable', { password });

        expect(res.status).toBe(400);
        expect(await res.json()).toMatchObject({ code: 'INVALID_PASSWORD' });
        expect(await twoFactorEnabledOf(authApp, jar)).toBe(true);
      },
    );

    it('désactive avec le bon mot de passe, garde la session et ne demande plus de code', async () => {
      const jar = await signUpAndVerify(authApp);
      await enableTwoFactor(authApp, jar);

      const res = await twoFactorCommand(authApp, jar, 'disable', { password: ana.password });

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ status: true });
      jar.store(res);
      expect(await twoFactorEnabledOf(authApp, jar)).toBe(false);
      const { res: signIn } = await signInWithPassword(authApp);
      expect(await signIn.json()).not.toHaveProperty('twoFactorRedirect');
    });

    it('régénère dix codes de secours : les anciens sont refusés, un nouveau ouvre la session', async () => {
      const jar = await signUpAndVerify(authApp);
      const { backupCodes: previous } = await enableTwoFactor(authApp, jar);

      const res = await twoFactorCommand(authApp, jar, 'generate-backup-codes', {
        password: ana.password,
      });

      expect(res.status).toBe(200);
      const body: unknown = await res.json();
      expect(objectKeys(body)).toEqual(['backupCodes', 'status']);
      const { backupCodes } = BackupCodesBodySchema.parse(body);
      expect(backupCodes).toHaveLength(10);
      expect(backupCodes.filter((code) => previous.includes(code))).toEqual([]);
      const [oldCode = ''] = previous;
      const [newCode = ''] = backupCodes;
      const stale = await verifySecondFactor(
        authApp,
        'backup-code',
        await signInWithPassword(authApp),
        oldCode,
      );
      expect(stale.status).toBe(401);
      expect(await stale.json()).toMatchObject({ code: 'INVALID_BACKUP_CODE' });
      const fresh = await verifySecondFactor(
        authApp,
        'backup-code',
        await signInWithPassword(authApp),
        newCode,
      );
      expect(fresh.status).toBe(200);
    });

    it('refuse 400 INVALID_PASSWORD de régénérer les codes avec un mot de passe faux, anciens codes valides', async () => {
      const jar = await signUpAndVerify(authApp);
      const { backupCodes } = await enableTwoFactor(authApp, jar);

      const res = await twoFactorCommand(authApp, jar, 'generate-backup-codes', {
        password: 'pas-le-bon-mot-de-passe',
      });

      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: 'INVALID_PASSWORD' });
      const [code = ''] = backupCodes;
      const res2 = await verifySecondFactor(
        authApp,
        'backup-code',
        await signInWithPassword(authApp),
        code,
      );
      expect(res2.status).toBe(200);
    });

    it.each(['enable', 'disable', 'generate-backup-codes'] as const)(
      'refuse 401 la commande %s sans session',
      async (command) => {
        const res = await twoFactorCommand(authApp, new CookieJar(), command, {
          password: ana.password,
        });

        expect(res.status).toBe(401);
      },
    );

    it('refuse 403 une activation avec cookie venue d’une origine étrangère, rien activé', async () => {
      const jar = await signUpAndVerify(authApp);

      const res = await twoFactorCommand(
        authApp,
        jar,
        'enable',
        { password: ana.password },
        { origin: 'https://evil.example' },
      );

      expect(res.status).toBe(403);
      expect(await twoFactorEnabledOf(authApp, jar)).toBe(false);
    });

    it('refuse 409 TWO_FACTOR_REQUIRES_PASSWORD de délier le mot de passe d’un compte 2FA, rien délié', async () => {
      const jar = await signUpAndVerify(authApp);
      await linkGoogle(authApp, jar, ANA_GOOGLE);
      await enableTwoFactor(authApp, jar);

      const res = await unlinkAccount(authApp, jar, await accountIdOf(authApp, jar, 'credential'));

      expect(res.status).toBe(409);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
      expect(await res.json()).toMatchObject({
        type: 'about:blank',
        status: 409,
        code: 'TWO_FACTOR_REQUIRES_PASSWORD',
      });
      expect(await providersOf(authApp, jar)).toEqual(['credential', 'google']);
      const { res: signIn } = await signInWithPassword(authApp);
      expect(await signIn.json()).toEqual({ twoFactorRedirect: true, twoFactorMethods: ['totp'] });
    });

    it('délie Google d’un compte 2FA, le mot de passe restant', async () => {
      const jar = await signUpAndVerify(authApp);
      await linkGoogle(authApp, jar, ANA_GOOGLE);
      await enableTwoFactor(authApp, jar);

      const res = await unlinkAccount(authApp, jar, await accountIdOf(authApp, jar, 'google'));

      expect(res.status).toBe(200);
      expect(await providersOf(authApp, jar)).toEqual(['credential']);
    });

    it('délie le mot de passe une fois la 2FA désactivée', async () => {
      const jar = await signUpAndVerify(authApp);
      await linkGoogle(authApp, jar, ANA_GOOGLE);
      await enableTwoFactor(authApp, jar);
      jar.store(await twoFactorCommand(authApp, jar, 'disable', { password: ana.password }));

      const res = await unlinkAccount(authApp, jar, await accountIdOf(authApp, jar, 'credential'));

      expect(res.status).toBe(200);
      expect(await providersOf(authApp, jar)).toEqual(['google']);
    });
  },
);

describe.each(Object.entries(harnesses))(
  'Déliaison d’un compte protégé par la double authentification — %s',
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

    async function protectedAccount(): Promise<CookieJar> {
      const jar = await signUpAndVerify(authApp);
      await linkGoogle(authApp, jar, ANA_GOOGLE);
      await enableTwoFactor(authApp, jar);
      return jar;
    }

    it('refuse 415 une déliaison du mot de passe envoyée en formulaire, rien délié', async () => {
      const jar = await protectedAccount();
      const credentialId = await accountIdOf(authApp, jar, 'credential');

      const res = await authApp.app.request('/api/auth/unlink-account', {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          cookie: jar.header(),
          origin: authApp.origin,
        },
        body: new URLSearchParams({ accountId: credentialId }).toString(),
      });

      expect(res.status).toBe(415);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
      expect(await providersOf(authApp, jar)).toEqual(['credential', 'google']);
    });

    it('refuse 400 problem+json une déliaison sans identifiant de compte, rien délié', async () => {
      const jar = await protectedAccount();

      const res = await postJson(
        authApp.app,
        '/api/auth/unlink-account',
        {},
        fromBrowser(authApp, jar),
      );

      expect(res.status).toBe(400);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
      expect(await res.json()).toMatchObject({ status: 400, errors: [{ path: 'accountId' }] });
      expect(await providersOf(authApp, jar)).toEqual(['credential', 'google']);
    });
  },
);
