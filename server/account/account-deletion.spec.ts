import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes.js';
import { GetSessionResponseSchema } from '../../src/app/core/models/session.model.js';
import { createApp } from '../app.js';
import { createAuth } from '../auth/auth.js';
import { createDrizzleFavoriteStore } from '../db/drizzle-favorite-store.js';
import { type AppDatabase, createDrizzleStore } from '../db/drizzle-store.js';
import * as schema from '../db/schema.js';
import { seedRecipes } from '../db/seed-data.js';
import { createInMemoryFavoriteStore } from '../favorites/favorite-store.js';
import { createInMemoryRateLimiter, forwardedClientIp, systemClock } from '../rate-limit.js';
import { createInMemoryStore } from '../store.js';
import { CookieJar, setCookies } from '../testing/cookies.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { RecordingEmailSender } from '../testing/recording-email-sender.js';
import { RecordingSecurityLog } from '../testing/recording-security-log.js';
import {
  aTestUser,
  browserRequest,
  openMagicLinkSession,
  openSession,
  type TestSession,
} from '../testing/session.js';
import { TEST_ORIGIN, type TestApp } from '../testing/test-app.js';
import { totpCodeFor } from '../testing/totp.js';
import { eraseAccountData } from './account-erasure.js';

const DELETE_USER = '/api/auth/delete-user';
const SESSION_OPENED_AT = Date.UTC(2026, 10, 8, 12, 0, 0);
const MINUTE_MS = 60_000;

const ana = aTestUser();
const bob = aTestUser({
  name: 'Bob',
  email: 'bob@famille.example',
  password: 'cheval-batterie-agrafe',
});

const demoIds = INITIAL_RECIPES.map((recipe) => recipe.id);
const [demo] = demoIds;
assert(demo, 'au moins une recette de démonstration');

const sorted = (ids: readonly string[]) => [...ids].sort((a, b) => a.localeCompare(b));

const RecipeIdsSchema = z.array(z.object({ id: z.string() }));
const CreatedRecipeSchema = z.object({ id: z.string() });
const FavoritesBodySchema = z.object({ recipeIds: z.array(z.string()) });
const TotpUriSchema = z.object({ totpURI: z.string().startsWith('otpauth://totp/') });

interface DeletionHarness extends TestApp {
  readonly db: AppDatabase | null;
  readonly dispose: () => Promise<void>;
}

async function pgliteHarness(): Promise<DeletionHarness> {
  const client = new PGlite();
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: 'server/db/migrations' });
  await seedRecipes(db, INITIAL_RECIPES);
  const recipes = createDrizzleStore(db);
  const favorites = createDrizzleFavoriteStore(db);
  return {
    ...assemble({ kind: 'drizzle', db }, { recipes, favorites }),
    db,
    dispose: () => client.close(),
  };
}

function memoryHarness(): Promise<DeletionHarness> {
  const recipes = createInMemoryStore();
  const favorites = createInMemoryFavoriteStore(recipes);
  return Promise.resolve({
    ...assemble({ kind: 'memory' }, { recipes, favorites }),
    db: null,
    dispose: () => Promise.resolve(),
  });
}

function assemble(
  database: Parameters<typeof createAuth>[0]['database'],
  ports: Parameters<typeof eraseAccountData>[0],
): TestApp {
  const emails = new RecordingEmailSender();
  const securityLog = new RecordingSecurityLog();
  const rateLimiter = createInMemoryRateLimiter();
  const auth = createAuth({
    database,
    secret: 'test-secret-9f8e7d6c5b4a39281706f5e4d3c2b1a0',
    baseURL: TEST_ORIGIN,
    trustedOrigins: [TEST_ORIGIN],
    stage: 'local',
    emailSender: emails,
    rateLimiter,
    clock: systemClock,
    eraseAccountData: eraseAccountData(ports),
  });
  const app = createApp({
    store: ports.recipes,
    favorites: ports.favorites,
    importRecipe: () => Promise.reject(new Error('import hors sujet')),
    allowedOrigins: [TEST_ORIGIN],
    rateLimiter,
    clock: systemClock,
    clientIp: forwardedClientIp,
    securityLog,
    auth,
  });
  return { app, emails, securityLog };
}

const harnesses: Record<string, () => Promise<DeletionHarness>> = {
  mémoire: memoryHarness,
  'Postgres (Drizzle + migrations)': pgliteHarness,
};

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const deleteAccount = (session: TestSession, body: unknown) =>
  session.request(DELETE_USER, json(body));

async function publish(session: TestSession, title: string): Promise<string> {
  const res = await session.request('/api/recipes', json(aCreateRecipeInput({ title })));
  assert(res.status === 201, `création refusée (${String(res.status)})`);
  return CreatedRecipeSchema.parse(await res.json()).id;
}

async function addFavorite(session: TestSession, recipeId: string): Promise<void> {
  const res = await session.request(`/api/me/favorites/${recipeId}`, { method: 'PUT' });
  assert(res.ok, `favori refusé (${String(res.status)})`);
}

async function favoritesOf(session: TestSession): Promise<readonly string[]> {
  const res = await session.request('/api/me/favorites');
  expect(res.status).toBe(200);
  return sorted(FavoritesBodySchema.parse(await res.json()).recipeIds);
}

async function catalogueIds({ app }: TestApp): Promise<readonly string[]> {
  const res = await app.request('/api/recipes');
  expect(res.status).toBe(200);
  return sorted(RecipeIdsSchema.parse(await res.json()).map((recipe) => recipe.id));
}

async function sessionEmailOf({ app }: TestApp, cookie: string): Promise<string | null> {
  const res = await app.request('/api/auth/get-session', { headers: { cookie } });
  return GetSessionResponseSchema.parse(await res.json())?.user.email ?? null;
}

const signInStatus = async ({ app }: TestApp, user = ana) =>
  (
    await app.request(
      '/api/auth/sign-in/email',
      json({ email: user.email, password: user.password }),
    )
  ).status;

async function signInOnOtherDevice({ app }: TestApp): Promise<string> {
  const jar = new CookieJar();
  jar.store(
    await app.request(
      '/api/auth/sign-in/email',
      json({ email: ana.email, password: ana.password }),
    ),
  );
  assert(jar.header() !== '', 'aucune seconde session ouverte');
  return jar.header();
}

/** Active la 2FA comme depuis l'espace personnel ; renvoie le cookie de la session reposée. */
async function enableTwoFactor({ app }: TestApp, session: TestSession): Promise<string> {
  const jar = new CookieJar();
  for (const pair of session.cookie.split('; ')) {
    jar.store(new Response(null, { headers: [['set-cookie', pair]] }));
  }
  const post = async (path: string, body: unknown) => {
    const res = await app.request(path, browserRequest(json(body), { cookie: jar.header() }));
    jar.store(res);
    return res;
  };
  const enable = await post('/api/auth/two-factor/enable', { password: ana.password });
  assert(enable.status === 200, `activation refusée (${String(enable.status)})`);
  const { totpURI } = TotpUriSchema.parse(await enable.json());
  const confirm = await post('/api/auth/two-factor/verify-totp', { code: totpCodeFor(totpURI) });
  assert(confirm.status === 200, `confirmation refusée (${String(confirm.status)})`);
  return jar.header();
}

describe.each(Object.entries(harnesses))('Suppression du compte — %s', (_name, makeHarness) => {
  let harness: DeletionHarness;

  beforeEach(async () => {
    harness = await makeHarness();
  });

  afterEach(async () => {
    vi.useRealTimers();
    await harness.dispose();
  });

  it('supprime le compte au bon mot de passe : 200, cookie de session effacé, session anonyme', async () => {
    const session = await openSession(harness, ana);

    const res = await deleteAccount(session, { password: ana.password });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, message: 'User deleted' });
    const cleared = setCookies(res).filter((cookie) => cookie.name.endsWith('.session_token'));
    expect(
      cleared.map((cookie) => cookie.value === '' || cookie.attributes.has('max-age=0')),
    ).toEqual([true]);
    expect(await sessionEmailOf(harness, session.cookie)).toBeNull();
  });

  it('ferme aussi les sessions du compte ouvertes sur d’autres appareils', async () => {
    const session = await openSession(harness, ana);
    const otherDevice = await signInOnOtherDevice(harness);

    await deleteAccount(session, { password: ana.password });

    expect(await sessionEmailOf(harness, otherDevice)).toBeNull();
  });

  it('efface les recettes et les favoris de l’auteur, sans toucher aux démos ni au compte d’un autre', async () => {
    const session = await openSession(harness, ana);
    const other = await openSession(harness, bob);
    const tarte = await publish(session, 'Tarte aux pommes');
    await publish(session, 'Soupe au pistou');
    const gratin = await publish(other, 'Gratin de Bob');
    await addFavorite(session, demo);
    await addFavorite(session, gratin);
    await addFavorite(other, tarte);
    await addFavorite(other, demo);

    const res = await deleteAccount(session, { password: ana.password });

    expect(res.status).toBe(200);
    expect(await catalogueIds(harness)).toEqual(sorted([...demoIds, gratin]));
    expect(await favoritesOf(other)).toEqual([demo]);
    expect(await sessionEmailOf(harness, other.cookie)).toBe(bob.email);
  });

  it('supprime au seul mot de passe un compte protégé par la 2FA, qui ne se connecte plus', async () => {
    const session = await openSession(harness, ana);
    const cookie = await enableTwoFactor(harness, session);

    const res = await harness.app.request(
      DELETE_USER,
      browserRequest(json({ password: ana.password }), { cookie }),
    );

    expect(res.status).toBe(200);
    expect(await signInStatus(harness)).toBe(401);
  });

  it('refuse 400 INVALID_PASSWORD un mauvais mot de passe, sans rien supprimer', async () => {
    const session = await openSession(harness, ana);
    const tarte = await publish(session, 'Tarte aux pommes');
    await addFavorite(session, demo);

    const res = await deleteAccount(session, { password: 'pas-le-bon-mot-de-passe' });

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'INVALID_PASSWORD' });
    expect(await sessionEmailOf(harness, session.cookie)).toBe(ana.email);
    expect(await catalogueIds(harness)).toEqual(sorted([...demoIds, tarte]));
    expect(await favoritesOf(session)).toEqual([demo]);
    expect(await signInStatus(harness)).toBe(200);
  });

  it.each<[string, unknown]>([
    ['sans champ de mot de passe', {}],
    ['avec un mot de passe vide', { password: '' }],
  ])(
    'refuse 400 PASSWORD_REQUIRED la suppression d’un compte à mot de passe %s, même sur une session fraîche, sans rien supprimer',
    async (_cas, body) => {
      const session = await openSession(harness, ana);
      const tarte = await publish(session, 'Tarte aux pommes');
      await addFavorite(session, demo);

      const res = await deleteAccount(session, body);

      expect(res.status).toBe(400);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
      expect(await res.json()).toMatchObject({
        type: 'about:blank',
        status: 400,
        code: 'PASSWORD_REQUIRED',
      });
      expect(await sessionEmailOf(harness, session.cookie)).toBe(ana.email);
      expect(await catalogueIds(harness)).toEqual(sorted([...demoIds, tarte]));
      expect(await favoritesOf(session)).toEqual([demo]);
      expect(await signInStatus(harness)).toBe(200);
    },
  );

  it.each<[string, string]>([
    ['avec le bon mot de passe', `password=${ana.password}`],
    ['sans mot de passe', ''],
  ])(
    'refuse 415 une suppression envoyée en formulaire %s, sans rien supprimer',
    async (_cas, body) => {
      const session = await openSession(harness, ana);
      const tarte = await publish(session, 'Tarte aux pommes');

      const res = await session.request(DELETE_USER, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body,
      });

      expect(res.status).toBe(415);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
      expect(await sessionEmailOf(harness, session.cookie)).toBe(ana.email);
      expect(await catalogueIds(harness)).toEqual(sorted([...demoIds, tarte]));
    },
  );

  it('supprime un compte sans mot de passe sur une session fraîche, ses recettes avec lui', async () => {
    const session = await openMagicLinkSession(harness, ana.email);
    await publish(session, 'Tarte aux pommes');

    const res = await deleteAccount(session, {});

    expect(res.status).toBe(200);
    expect(await sessionEmailOf(harness, session.cookie)).toBeNull();
    expect(await catalogueIds(harness)).toEqual(sorted(demoIds));
  });

  it('accepte encore la suppression sans mot de passe d’une session ouverte il y a 9 min 59 s', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(SESSION_OPENED_AT);
    const session = await openMagicLinkSession(harness, ana.email);
    vi.setSystemTime(SESSION_OPENED_AT + 10 * MINUTE_MS - 1_000);

    const res = await deleteAccount(session, {});

    expect(res.status).toBe(200);
    expect(await sessionEmailOf(harness, session.cookie)).toBeNull();
  });

  it('refuse 400 SESSION_EXPIRED la suppression sans mot de passe d’une session ouverte il y a 10 min, sans rien supprimer', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(SESSION_OPENED_AT);
    const session = await openMagicLinkSession(harness, ana.email);
    const tarte = await publish(session, 'Tarte aux pommes');
    vi.setSystemTime(SESSION_OPENED_AT + 10 * MINUTE_MS);

    const res = await deleteAccount(session, {});

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'SESSION_EXPIRED' });
    expect(await sessionEmailOf(harness, session.cookie)).toBe(ana.email);
    expect(await catalogueIds(harness)).toEqual(sorted([...demoIds, tarte]));
  });

  it('laisse se réinscrire avec la même adresse : nouveau compte, sans les recettes de l’ancien', async () => {
    const session = await openSession(harness, ana);
    await publish(session, 'Tarte aux pommes');
    const deleted = await deleteAccount(session, { password: ana.password });
    expect(deleted.status).toBe(200);

    const again = await openSession(harness, ana);

    expect(again.userId).not.toBe(session.userId);
    expect(await sessionEmailOf(harness, again.cookie)).toBe(ana.email);
    const mine = await again.request('/api/me/recipes');
    expect(await mine.json()).toEqual({ recipes: [], hasMore: false });
  });

  it('refuse 401 une suppression sans session', async () => {
    const res = await harness.app.request(
      DELETE_USER,
      browserRequest(json({ password: ana.password })),
    );

    expect(res.status).toBe(401);
  });

  it('refuse 403 une suppression avec cookie venue d’une origine étrangère, sans rien supprimer', async () => {
    const session = await openSession(harness, ana);

    const res = await harness.app.request(
      DELETE_USER,
      browserRequest(json({ password: ana.password }), {
        cookie: session.cookie,
        origin: 'https://evil.example',
      }),
    );

    expect(res.status).toBe(403);
    expect(await sessionEmailOf(harness, session.cookie)).toBe(ana.email);
    expect(await signInStatus(harness)).toBe(200);
  });
});

describe('Suppression du compte — Postgres : lignes effacées en base', () => {
  let harness: DeletionHarness;
  let db: AppDatabase;

  beforeEach(async () => {
    harness = await pgliteHarness();
    assert(harness.db, 'base Postgres attendue');
    db = harness.db;
  });

  afterEach(async () => {
    await harness.dispose();
  });

  const rowsOf = async (userId: string) => ({
    users: await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(eq(schema.users.id, userId)),
    sessions: await db
      .select({ id: schema.sessions.id })
      .from(schema.sessions)
      .where(eq(schema.sessions.userId, userId)),
    accounts: await db
      .select({ id: schema.accounts.id })
      .from(schema.accounts)
      .where(eq(schema.accounts.userId, userId)),
    twoFactors: await db
      .select({ id: schema.twoFactors.id })
      .from(schema.twoFactors)
      .where(eq(schema.twoFactors.userId, userId)),
    favorites: await db
      .select({ recipeId: schema.favorites.recipeId })
      .from(schema.favorites)
      .where(eq(schema.favorites.userId, userId)),
    recipes: await db
      .select({ id: schema.recipes.id })
      .from(schema.recipes)
      .where(eq(schema.recipes.ownerId, userId)),
  });

  it('efface l’utilisateur, ses sessions, ses comptes liés, sa 2FA, ses favoris et ses recettes', async () => {
    const session = await openSession(harness, ana);
    await publish(session, 'Tarte aux pommes');
    await addFavorite(session, demo);
    const cookie = await enableTwoFactor(harness, session);
    const before = await rowsOf(session.userId);
    assert(
      Object.values(before).every((rows) => rows.length > 0),
      'chaque table porte une ligne du compte avant suppression',
    );

    const res = await harness.app.request(
      DELETE_USER,
      browserRequest(json({ password: ana.password }), { cookie }),
    );

    expect(res.status).toBe(200);
    expect(await rowsOf(session.userId)).toEqual({
      users: [],
      sessions: [],
      accounts: [],
      twoFactors: [],
      favorites: [],
      recipes: [],
    });
  });
});
