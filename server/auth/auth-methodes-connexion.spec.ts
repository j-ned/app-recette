import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GOOGLE } from '../testing/google.js';
import {
  accountIdOf,
  ana,
  ANA_GOOGLE,
  type AuthApp,
  authorizationUrlOf,
  bob,
  buildAuthApp,
  type DatabaseHarness,
  harnesses,
  linkGoogle,
  LOCAL,
  postJson,
  providersOf,
  redirectedTo,
  requestGoogleLink,
  SECURITY_PAGE,
  signIn,
  signUpAndVerify,
  signUpAndVerifyAs,
  unlinkAccount,
} from '../testing/auth-spec-harness.js';

describe.each(Object.entries(harnesses))('Méthodes de connexion — %s', (_name, makeHarness) => {
  let harness: DatabaseHarness;
  let authApp: AuthApp;

  beforeEach(async () => {
    harness = await makeHarness();
    authApp = buildAuthApp(harness.database, LOCAL, { google: GOOGLE });
  });

  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await harness.dispose();
  });

  it('liste une seule méthode, credential, pour un compte inscrit par mot de passe', async () => {
    const jar = await signUpAndVerify(authApp);

    expect(await providersOf(authApp, jar)).toEqual(['credential']);
  });

  it('renvoie l’URL d’autorisation Google pour lier le compte, sans appel réseau', async () => {
    const outboundFetch = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('aucun appel réseau sortant en test'));
    const jar = await signUpAndVerify(authApp);

    const res = await requestGoogleLink(authApp, jar);

    expect(res.status).toBe(200);
    const body: unknown = await res.json();
    expect(body).toMatchObject({ redirect: false });
    const url = authorizationUrlOf(body);
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('client_id')).toBe(GOOGLE.clientId);
    expect(url.searchParams.get('redirect_uri')).toBe(`${LOCAL.origin}/api/auth/callback/google`);
    expect(outboundFetch).not.toHaveBeenCalled();
  });

  it('lie Google au retour de l’autorisation et ramène sur la rubrique Sécurité', async () => {
    const jar = await signUpAndVerify(authApp);

    const res = await linkGoogle(authApp, jar, ANA_GOOGLE);

    expect(res.status).toBe(302);
    expect(redirectedTo(res, authApp.origin)).toBe(SECURITY_PAGE);
    expect(await providersOf(authApp, jar)).toEqual(['credential', 'google']);
  });

  it('refuse de lier un compte Google à une autre adresse et le dit en ?error=email_does_not_match', async () => {
    const jar = await signUpAndVerify(authApp);

    const res = await linkGoogle(authApp, jar, { sub: ANA_GOOGLE.sub, email: bob.email });

    expect(res.status).toBe(302);
    expect(redirectedTo(res, authApp.origin)).toBe(`${SECURITY_PAGE}?error=email_does_not_match`);
    expect(await providersOf(authApp, jar)).toEqual(['credential']);
  });

  it('refuse de lier un compte Google déjà lié à un autre compte', async () => {
    const bobJar = await signUpAndVerifyAs(authApp, bob);
    await linkGoogle(authApp, bobJar, { sub: ANA_GOOGLE.sub, email: bob.email });
    const jar = await signUpAndVerifyAs(authApp, ana);

    const res = await linkGoogle(authApp, jar, ANA_GOOGLE);

    expect(redirectedTo(res, authApp.origin)).toBe(
      `${SECURITY_PAGE}?error=account_already_linked_to_different_user`,
    );
    expect(await providersOf(authApp, jar)).toEqual(['credential']);
    expect(await providersOf(authApp, bobJar)).toEqual(['credential', 'google']);
  });

  it('refuse 400 FAILED_TO_UNLINK_LAST_ACCOUNT de délier la dernière méthode, qui reste utilisable', async () => {
    const jar = await signUpAndVerify(authApp);

    const res = await unlinkAccount(authApp, jar, await accountIdOf(authApp, jar, 'credential'));

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'FAILED_TO_UNLINK_LAST_ACCOUNT' });
    expect(await providersOf(authApp, jar)).toEqual(['credential']);
    expect((await signIn(authApp.app, ana.password)).status).toBe(200);
  });

  it('délie Google quand le mot de passe reste', async () => {
    const jar = await signUpAndVerify(authApp);
    await linkGoogle(authApp, jar, ANA_GOOGLE);

    const res = await unlinkAccount(authApp, jar, await accountIdOf(authApp, jar, 'google'));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: true });
    expect(await providersOf(authApp, jar)).toEqual(['credential']);
  });

  it('délie le mot de passe quand Google reste : la connexion par mot de passe est refusée ensuite', async () => {
    const jar = await signUpAndVerify(authApp);
    await linkGoogle(authApp, jar, ANA_GOOGLE);

    const res = await unlinkAccount(authApp, jar, await accountIdOf(authApp, jar, 'credential'));

    expect(res.status).toBe(200);
    expect(await providersOf(authApp, jar)).toEqual(['google']);
    expect((await signIn(authApp.app, ana.password)).status).toBe(401);
  });

  it('refuse 400 ACCOUNT_NOT_FOUND de délier la méthode d’un autre compte, qui reste intacte', async () => {
    const bobJar = await signUpAndVerifyAs(authApp, bob);
    const bobCredential = await accountIdOf(authApp, bobJar, 'credential');
    const jar = await signUpAndVerifyAs(authApp, ana);
    await linkGoogle(authApp, jar, ANA_GOOGLE);

    const res = await unlinkAccount(authApp, jar, bobCredential);

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'ACCOUNT_NOT_FOUND' });
    expect(await providersOf(authApp, bobJar)).toEqual(['credential']);
    expect(await providersOf(authApp, jar)).toEqual(['credential', 'google']);
  });

  it('accepte de délier sur une session ouverte il y a 9 min 59 s', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const openedAt = Date.UTC(2026, 10, 8, 12, 0, 0);
    vi.setSystemTime(openedAt);
    const jar = await signUpAndVerify(authApp);
    await linkGoogle(authApp, jar, ANA_GOOGLE);
    vi.setSystemTime(openedAt + 9 * 60_000 + 59_000);

    const res = await unlinkAccount(authApp, jar, await accountIdOf(authApp, jar, 'google'));

    expect(res.status).toBe(200);
    expect(await providersOf(authApp, jar)).toEqual(['credential']);
  });

  it('refuse 403 SESSION_NOT_FRESH de délier sur une session ouverte il y a 10 min 1 s, rien délié', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const openedAt = Date.UTC(2026, 10, 8, 12, 0, 0);
    vi.setSystemTime(openedAt);
    const jar = await signUpAndVerify(authApp);
    await linkGoogle(authApp, jar, ANA_GOOGLE);
    vi.setSystemTime(openedAt + 10 * 60_000 + 1_000);

    const res = await unlinkAccount(authApp, jar, await accountIdOf(authApp, jar, 'google'));

    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ code: 'SESSION_NOT_FRESH' });
    expect(await providersOf(authApp, jar)).toEqual(['credential', 'google']);
  });

  it.each([
    ['la demande de liaison', '/api/auth/link-social', { provider: 'google' }],
    ['la déliaison', '/api/auth/unlink-account', { accountId: 'account-quelconque' }],
  ])('refuse 401 %s sans session', async (_cas, path, body) => {
    const res = await postJson(authApp.app, path, body, { origin: authApp.origin });

    expect(res.status).toBe(401);
  });

  it('refuse 403 une demande de liaison avec cookie venue d’une origine étrangère', async () => {
    const jar = await signUpAndVerify(authApp);

    const res = await requestGoogleLink(authApp, jar, { origin: 'https://evil.example' });

    expect(res.status).toBe(403);
  });

  it('refuse 403 une déliaison avec cookie venue d’une origine étrangère, rien délié', async () => {
    const jar = await signUpAndVerify(authApp);
    await linkGoogle(authApp, jar, ANA_GOOGLE);

    const res = await unlinkAccount(authApp, jar, await accountIdOf(authApp, jar, 'google'), {
      origin: 'https://evil.example',
    });

    expect(res.status).toBe(403);
    expect(await providersOf(authApp, jar)).toEqual(['credential', 'google']);
  });
});
