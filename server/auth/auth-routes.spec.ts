import { describe, expect, it } from 'vitest';
import { browserRequest } from '../testing/session';
import { buildTestApp } from '../testing/test-app';

const fixedClock = { now: () => Date.UTC(2026, 10, 6, 12, 0, 30) };

const ATTACKER_IP = '203.0.113.7';
const OTHER_IP = '198.51.100.9';

type TestApp = ReturnType<typeof buildTestApp>['app'];

const postFrom = (app: TestApp, path: string, ip: string, body: unknown) =>
  app.request(
    path,
    browserRequest({
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
      body: JSON.stringify(body),
    }),
  );

const signInFrom = (app: TestApp, ip: string) =>
  postFrom(app, '/api/auth/sign-in/email', ip, {
    email: 'inconnu@famille.example',
    password: 'mauvais-mot-de-passe',
  });

const signUpFrom = (app: TestApp, ip: string, n: number) =>
  postFrom(app, '/api/auth/sign-up/email', ip, {
    name: `Membre ${String(n)}`,
    email: `membre-${String(n)}@famille.example`,
    password: 'correct-horse-battery',
    callbackURL: '/',
  });

const sendVerificationFrom = (app: TestApp, ip: string) =>
  postFrom(app, '/api/auth/send-verification-email', ip, {
    email: 'inconnu@famille.example',
    callbackURL: '/',
  });

async function statusesOf(
  requests: readonly (() => Response | Promise<Response>)[],
): Promise<number[]> {
  const statuses: number[] = [];
  for (const request of requests) statuses.push((await request()).status);
  return statuses;
}

async function expectRateLimited(res: Response): Promise<void> {
  expect(res.status).toBe(429);
  expect(res.headers.get('retry-after')).toBe('30');
  expect(res.headers.get('content-type')).toContain('application/problem+json');
  expect(await res.json()).toMatchObject({ type: 'about:blank', status: 429 });
}

const times = (n: number) => Array.from({ length: n }, (_, i) => i);

describe('Limitation de débit des routes d’authentification', () => {
  it('répond 429 avec Retry-After à la 11ᵉ connexion par mot de passe de la minute pour une IP', async () => {
    const { app } = buildTestApp({ clock: fixedClock });

    const allowed = await statusesOf(times(10).map(() => () => signInFrom(app, ATTACKER_IP)));
    const blocked = await signInFrom(app, ATTACKER_IP);
    const otherIp = await signInFrom(app, OTHER_IP);

    expect(allowed).toEqual(times(10).map(() => 401));
    await expectRateLimited(blocked);
    expect(otherIp.status).toBe(401);
  });

  it('répond 429 à la 11ᵉ inscription de la minute pour une IP', async () => {
    const { app } = buildTestApp({ clock: fixedClock });

    const allowed = await statusesOf(times(10).map((n) => () => signUpFrom(app, ATTACKER_IP, n)));
    const blocked = await signUpFrom(app, ATTACKER_IP, 10);
    const otherIp = await signUpFrom(app, OTHER_IP, 11);

    expect(allowed).toEqual(times(10).map(() => 200));
    await expectRateLimited(blocked);
    expect(otherIp.status).toBe(200);
  });

  it('partage un seul budget de 10 par minute entre connexion et inscription', async () => {
    const { app } = buildTestApp({ clock: fixedClock });

    const signIns = await statusesOf(times(5).map(() => () => signInFrom(app, ATTACKER_IP)));
    const signUps = await statusesOf(times(5).map((n) => () => signUpFrom(app, ATTACKER_IP, n)));
    const blocked = await signInFrom(app, ATTACKER_IP);

    expect([...signIns, ...signUps]).toEqual([
      ...times(5).map(() => 401),
      ...times(5).map(() => 200),
    ]);
    await expectRateLimited(blocked);
  });

  it('répond 429 au 6ᵉ renvoi d’email de vérification de la minute pour une IP', async () => {
    const { app } = buildTestApp({ clock: fixedClock });

    const allowed = await statusesOf(
      times(5).map(() => () => sendVerificationFrom(app, ATTACKER_IP)),
    );
    const blocked = await sendVerificationFrom(app, ATTACKER_IP);
    const otherIp = await sendVerificationFrom(app, OTHER_IP);

    expect(allowed).toEqual(times(5).map(() => 200));
    await expectRateLimited(blocked);
    expect(otherIp.status).toBe(200);
  });

  it('ne limite jamais la lecture de session, même budget de connexion épuisé', async () => {
    const { app } = buildTestApp({ clock: fixedClock });
    await statusesOf(times(11).map(() => () => signInFrom(app, ATTACKER_IP)));

    const statuses = await statusesOf(
      times(30).map(
        () => () =>
          app.request('/api/auth/get-session', { headers: { 'x-forwarded-for': ATTACKER_IP } }),
      ),
    );

    expect(statuses).toEqual(times(30).map(() => 200));
  });
});
