import { assert } from 'vitest';
import { GetSessionResponseSchema } from '../../src/app/core/models/session.model.js';
import { CookieJar, setCookies } from './cookies.js';
import type { RecordingEmailSender } from './recording-email-sender.js';
import { TEST_ORIGIN, type TestApp } from './test-app.js';

export interface TestUser {
  readonly name: string;
  readonly email: string;
  readonly password: string;
}

export const aTestUser = (overrides: Partial<TestUser> = {}): TestUser => ({
  name: 'Ana',
  email: 'ana@famille.example',
  password: 'correct-horse-battery',
  ...overrides,
});

interface BrowserContext {
  readonly cookie?: string;
  readonly origin?: string;
}

/** Un navigateur envoie `Origin` sur toute requête non `GET`, même vers sa propre origine. */
export function browserRequest(
  init: RequestInit = {},
  { cookie, origin = TEST_ORIGIN }: BrowserContext = {},
): RequestInit {
  const headers = new Headers(init.headers);
  headers.set('origin', origin);
  if (cookie !== undefined) headers.set('cookie', cookie);
  return { ...init, headers };
}

export interface TestSession {
  readonly cookie: string;
  readonly userId: string;
  readonly email: string;
  readonly request: (path: string, init?: RequestInit) => Promise<Response>;
  readonly signOut: () => Promise<void>;
}

function verificationLinkTo(emails: RecordingEmailSender, to: string): URL {
  const email = emails.sent.filter((message) => message.to === to).at(-1);
  assert(email, `aucun email envoyé à ${to}`);
  const match = /https?:\/\/\S+\/api\/auth\/verify-email\?\S+/.exec(email.text);
  assert(match, 'aucun lien de vérification dans le texte de l’email');
  return new URL(match[0]);
}

function magicLinkTo(emails: RecordingEmailSender, to: string): URL {
  const email = emails.sent.filter((message) => message.to === to).at(-1);
  assert(email, `aucun email envoyé à ${to}`);
  const match = /https?:\/\/\S+\/api\/auth\/magic-link\/verify\?\S+/.exec(email.text);
  assert(match, 'aucun lien magique dans le texte de l’email');
  return new URL(match[0]);
}

export async function openSession(
  testApp: TestApp,
  user: TestUser = aTestUser(),
): Promise<TestSession> {
  const { app, emails } = testApp;
  const signUp = await app.request('/api/auth/sign-up/email', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...user, callbackURL: '/' }),
  });
  assert(signUp.status === 200, `inscription refusée (${String(signUp.status)})`);
  // Le lien s'ouvre dans le navigateur de l'inscription : sans sa preuve, le mot de passe serait retiré.
  const browser = new CookieJar();
  browser.store(signUp);
  return sessionFromLink(testApp, verificationLinkTo(emails, user.email), browser);
}

/** Compte créé par lien magique : aucun mot de passe, aucune ligne `account`. */
export async function openMagicLinkSession(
  testApp: TestApp,
  email: string = aTestUser().email,
): Promise<TestSession> {
  const res = await testApp.app.request('/api/auth/sign-in/magic-link', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, callbackURL: '/' }),
  });
  assert(res.status === 200, `lien magique refusé (${String(res.status)})`);
  return sessionFromLink(testApp, magicLinkTo(testApp.emails, email));
}

async function sessionFromLink(
  { app }: TestApp,
  link: URL,
  jar = new CookieJar(),
): Promise<TestSession> {
  const opened = await app.request(link.pathname + link.search, {
    headers: { cookie: jar.header() },
  });
  jar.store(opened);
  const cookie = jar.header();
  assert(
    setCookies(opened).some(({ name }) => name.endsWith('.session_token')),
    'aucune session ouverte par le lien',
  );
  const current = GetSessionResponseSchema.parse(
    await (await app.request('/api/auth/get-session', { headers: { cookie } })).json(),
  );
  assert(current, 'aucune session lisible après vérification');

  return {
    cookie,
    userId: current.user.id,
    email: current.user.email,
    request: async (path, init) => app.request(path, browserRequest(init, { cookie })),
    async signOut() {
      const res = await app.request(
        '/api/auth/sign-out',
        browserRequest(
          { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' },
          { cookie },
        ),
      );
      assert(res.status === 200, `déconnexion refusée (${String(res.status)})`);
    },
  };
}
