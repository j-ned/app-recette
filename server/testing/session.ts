import { assert } from 'vitest';
import { GetSessionResponseSchema } from '../../src/app/core/models/session.model.js';
import { CookieJar } from './cookies.js';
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

export async function openSession(
  { app, emails }: TestApp,
  user: TestUser = aTestUser(),
): Promise<TestSession> {
  const signUp = await app.request('/api/auth/sign-up/email', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...user, callbackURL: '/' }),
  });
  assert(signUp.status === 200, `inscription refusée (${String(signUp.status)})`);
  const link = verificationLinkTo(emails, user.email);
  const jar = new CookieJar();
  jar.store(await app.request(link.pathname + link.search));
  const cookie = jar.header();
  assert(cookie !== '', 'aucune session ouverte par le lien de vérification');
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
