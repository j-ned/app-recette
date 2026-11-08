import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';
import { CookieJar } from '../testing/cookies.js';
import {
  ana,
  type AuthApp,
  buildAuthApp,
  type DatabaseHarness,
  DeviceSessionsBodySchema,
  harnesses,
  linkSentTo,
  listMySessions,
  MY_SESSIONS,
  mySessions,
  openLink,
  postJson,
  sessionCookie,
  sessionEmail,
  sessionTokenOf,
  signUp,
  signUpAndOpenSession,
  signUpAndVerify,
} from '../testing/auth-spec-harness.js';

const IPHONE_SAFARI =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

const WINDOWS_EDGE =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.2849.68';

const DEVICE_IP = '203.0.113.42';

const DAY_MS = 24 * 60 * 60_000;

interface Device {
  readonly jar: CookieJar;
  readonly token: string;
}

async function signInOnDevice(authApp: AuthApp, userAgent: string): Promise<Device> {
  const res = await postJson(
    authApp.app,
    '/api/auth/sign-in/email',
    { email: ana.email, password: ana.password },
    { 'user-agent': userAgent, 'x-forwarded-for': DEVICE_IP },
  );
  assert(res.status === 200, `connexion refusée (${String(res.status)})`);
  const jar = new CookieJar();
  jar.store(res);
  return { jar, token: sessionTokenOf(sessionCookie(res)) };
}

async function sessionIdOn(authApp: AuthApp, jar: CookieJar, userAgent: string | null) {
  const match = (await mySessions(authApp, jar)).find((s) => s.userAgent === userAgent);
  assert(match, `aucune session pour l’appareil ${String(userAgent)}`);
  return match.id;
}

const revokeMySession = (authApp: AuthApp, jar: CookieJar, id: string) =>
  authApp.app.request(`${MY_SESSIONS}/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { cookie: jar.header(), origin: authApp.origin },
  });

describe.each(Object.entries(harnesses))('Appareils connectés — %s', (_name, makeHarness) => {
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

  it('liste les sessions actives du compte avec leur appareil, la courante marquée', async () => {
    await signUpAndVerify(authApp);
    await signInOnDevice(authApp, IPHONE_SAFARI);
    const laptop = await signInOnDevice(authApp, WINDOWS_EDGE);

    const res = await listMySessions(authApp, laptop.jar);

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    const sessions = DeviceSessionsBodySchema.parse(await res.json());
    expect(sessions).toHaveLength(3);
    expect(sessions.map(({ current, userAgent }) => ({ current, userAgent }))).toEqual(
      expect.arrayContaining([
        { current: false, userAgent: null },
        { current: false, userAgent: IPHONE_SAFARI },
        { current: true, userAgent: WINDOWS_EDGE },
      ]),
    );
  });

  it('n’expose ni jeton ni adresse IP, même pour des sessions ouvertes il y a plus de dix minutes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const openedAt = Date.UTC(2026, 10, 8, 12, 0, 0);
    vi.setSystemTime(openedAt);
    const { token: verifiedToken } = await signUpAndOpenSession(authApp);
    const phone = await signInOnDevice(authApp, IPHONE_SAFARI);
    const laptop = await signInOnDevice(authApp, WINDOWS_EDGE);
    vi.setSystemTime(openedAt + 60 * 60_000);

    const res = await listMySessions(authApp, laptop.jar);

    expect(res.status).toBe(200);
    const raw = await res.text();
    for (const token of [verifiedToken, phone.token, laptop.token]) {
      expect(raw).not.toContain(token);
    }
    expect(raw).not.toContain(DEVICE_IP);
    expect(DeviceSessionsBodySchema.parse(JSON.parse(raw))).toHaveLength(3);
  });

  it('déconnecte une autre de mes sessions : 204, son cookie n’ouvre plus rien', async () => {
    await signUpAndVerify(authApp);
    const phone = await signInOnDevice(authApp, IPHONE_SAFARI);
    const laptop = await signInOnDevice(authApp, WINDOWS_EDGE);
    const phoneSession = await sessionIdOn(authApp, laptop.jar, IPHONE_SAFARI);

    const res = await revokeMySession(authApp, laptop.jar, phoneSession);

    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    expect(await sessionEmail(authApp.app, phone.jar.header())).toBeUndefined();
    expect(await sessionEmail(authApp.app, laptop.jar.header())).toBe(ana.email);
    expect((await mySessions(authApp, laptop.jar)).map((s) => s.id)).not.toContain(phoneSession);
  });

  it('répond 404 à la révocation de la session d’un autre compte, qui reste ouverte', async () => {
    await signUpAndVerify(authApp);
    const laptop = await signInOnDevice(authApp, WINDOWS_EDGE);
    const bob = { name: 'Bob', email: 'bob@famille.example', password: 'bob-horse-battery' };
    await signUp(authApp.app, { ...bob, callbackURL: '/' });
    const bobJar = new CookieJar();
    bobJar.store(
      await openLink(authApp.app, linkSentTo(authApp.emails, bob.email, '/api/auth/verify-email')),
    );
    const [bobSession] = await mySessions(authApp, bobJar);
    assert(bobSession, 'aucune session pour Bob');

    const res = await revokeMySession(authApp, laptop.jar, bobSession.id);

    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(await res.json()).toMatchObject({ status: 404 });
    expect(await sessionEmail(authApp.app, bobJar.header())).toBe(bob.email);
  });

  it('répond 404 à la révocation d’une session inconnue', async () => {
    await signUpAndVerify(authApp);
    const laptop = await signInOnDevice(authApp, WINDOWS_EDGE);

    const res = await revokeMySession(authApp, laptop.jar, 'session-inconnue');

    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(await mySessions(authApp, laptop.jar)).toHaveLength(2);
  });

  it('refuse 409 CURRENT_SESSION la révocation de la session courante, qui reste ouverte', async () => {
    await signUpAndVerify(authApp);
    const laptop = await signInOnDevice(authApp, WINDOWS_EDGE);
    const current = await sessionIdOn(authApp, laptop.jar, WINDOWS_EDGE);

    const res = await revokeMySession(authApp, laptop.jar, current);

    expect(res.status).toBe(409);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(await res.json()).toMatchObject({ status: 409, code: 'CURRENT_SESSION' });
    expect(await sessionEmail(authApp.app, laptop.jar.header())).toBe(ana.email);
  });

  it('ne liste pas une session expirée et répond 404 à sa révocation', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const openedAt = Date.UTC(2026, 10, 1, 12, 0, 0);
    vi.setSystemTime(openedAt);
    await signUpAndVerify(authApp);
    await signInOnDevice(authApp, IPHONE_SAFARI);
    vi.setSystemTime(openedAt + 6 * DAY_MS);
    const laptop = await signInOnDevice(authApp, WINDOWS_EDGE);
    const phoneSession = await sessionIdOn(authApp, laptop.jar, IPHONE_SAFARI);
    vi.setSystemTime(openedAt + 7 * DAY_MS + 60_000);

    const listed = await mySessions(authApp, laptop.jar);
    const res = await revokeMySession(authApp, laptop.jar, phoneSession);

    expect(listed.map(({ current, userAgent }) => ({ current, userAgent }))).toEqual([
      { current: true, userAgent: WINDOWS_EDGE },
    ]);
    expect(res.status).toBe(404);
  });

  it('ne garde que la session courante après la déconnexion des autres appareils', async () => {
    const verified = await signUpAndVerify(authApp);
    const phone = await signInOnDevice(authApp, IPHONE_SAFARI);
    const laptop = await signInOnDevice(authApp, WINDOWS_EDGE);

    const res = await postJson(
      authApp.app,
      '/api/auth/revoke-other-sessions',
      {},
      { cookie: laptop.jar.header(), origin: authApp.origin },
    );

    expect(res.status).toBe(200);
    expect(
      (await mySessions(authApp, laptop.jar)).map(({ current, userAgent }) => ({
        current,
        userAgent,
      })),
    ).toEqual([{ current: true, userAgent: WINDOWS_EDGE }]);
    expect(await sessionEmail(authApp.app, phone.jar.header())).toBeUndefined();
    expect(await sessionEmail(authApp.app, verified.header())).toBeUndefined();
  });
});
