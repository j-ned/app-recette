import type { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';
import * as schema from '../db/schema.js';
import {
  ana,
  ANA_GOOGLE,
  type AuthApp,
  buildAuthApp,
  linkGoogle,
  linkSentTo,
  LOCAL,
  openLink,
  postJson,
  providersOf,
  signIn,
  signUpAndVerify,
} from '../testing/auth-spec-harness.js';
import { GOOGLE } from '../testing/google.js';
import { migratedPglite } from '../testing/pglite.js';

const requestPasswordReset = (app: AuthApp['app']) =>
  postJson(app, '/api/auth/request-password-reset', {
    email: ana.email,
    redirectTo: '/reinitialiser-mot-de-passe',
  });

const resetPassword = (app: AuthApp['app'], token: string, newPassword: string) =>
  postJson(app, '/api/auth/reset-password', { token, newPassword });

async function resetTokenFrom(authApp: AuthApp): Promise<string> {
  const res = await openLink(
    authApp.app,
    linkSentTo(authApp.emails, ana.email, '/api/auth/reset-password/'),
  );
  const token = new URL(res.headers.get('location') ?? '', authApp.origin).searchParams.get(
    'token',
  );
  assert(token, 'aucun jeton dans la redirection');
  return token;
}

describe('Jetons au repos — une copie de la base ne donne rien de rejouable (Postgres)', () => {
  let client: PGlite;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let authApp: AuthApp;

  beforeEach(async () => {
    client = await migratedPglite();
    db = drizzle({ client, schema });
    authApp = buildAuthApp({ kind: 'drizzle', db }, LOCAL, { google: GOOGLE });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await client.close();
  });

  it("ne stocke que l'empreinte du jeton de réinitialisation envoyé par email, et le lien fonctionne", async () => {
    await signUpAndVerify(authApp);
    await requestPasswordReset(authApp.app);
    const token = await resetTokenFrom(authApp);

    const rows = await db.select().from(schema.verifications);
    const reset = await resetPassword(authApp.app, token, 'nouveau-mot-de-passe-solide');

    expect(rows.filter((row) => row.identifier.startsWith('reset-password:'))).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(token);
    expect(reset.status).toBe(200);
    expect((await signIn(authApp.app, 'nouveau-mot-de-passe-solide')).status).toBe(200);
  });

  it('accepte une fois, pas deux, un lien de réinitialisation émis avant le passage aux empreintes', async () => {
    await signUpAndVerify(authApp);
    const [user] = await db.select().from(schema.users).where(eq(schema.users.email, ana.email));
    assert(user, 'compte introuvable');
    await db.insert(schema.verifications).values({
      id: 'lien-ancien',
      identifier: 'reset-password:jeton-emis-avant',
      value: user.id,
      expiresAt: new Date(Date.now() + 3_600_000),
    });

    const first = await resetPassword(
      authApp.app,
      'jeton-emis-avant',
      'nouveau-mot-de-passe-solide',
    );
    const second = await resetPassword(
      authApp.app,
      'jeton-emis-avant',
      'encore-un-autre-mot-de-passe',
    );

    expect(first.status).toBe(200);
    expect(second.status).toBe(400);
    expect((await signIn(authApp.app, 'nouveau-mot-de-passe-solide')).status).toBe(200);
  });

  it('lie Google sans garder aucun des jetons que Google a remis', async () => {
    const jar = await signUpAndVerify(authApp);

    const linked = await linkGoogle(authApp, jar, ANA_GOOGLE);

    expect(linked.status).toBe(302);
    expect(await providersOf(authApp, jar)).toEqual(['credential', 'google']);
    const [account] = await db
      .select()
      .from(schema.accounts)
      .where(eq(schema.accounts.providerId, 'google'));
    expect(account).toMatchObject({ accessToken: null, refreshToken: null, idToken: null });
  });
});
