import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes.js';
import { CommentPageSchema } from '../../src/app/core/models/recipe-comment.model.js';
import { VoteTallySchema } from '../../src/app/core/models/recipe-vote.model.js';
import { GetSessionResponseSchema } from '../../src/app/core/models/session.model.js';
import { type UploadPurpose, UploadTicketSchema } from '../../src/app/core/models/upload.model.js';
import { createApp } from '../app.js';
import { UserIdSchema } from '../auth/auth-service.js';
import { createAuth } from '../auth/auth.js';
import { createDrizzleCommentStore } from '../db/drizzle-comment-store.js';
import { createDrizzleFavoriteStore } from '../db/drizzle-favorite-store.js';
import { createDrizzleGroupStore } from '../db/drizzle-group-store.js';
import { createDrizzleMessageStore } from '../db/drizzle-message-store.js';
import { type AppDatabase, createDrizzleStore } from '../db/drizzle-store.js';
import { createDrizzleUploadStore } from '../db/drizzle-upload-store.js';
import { createDrizzleVoteStore } from '../db/drizzle-vote-store.js';
import * as schema from '../db/schema.js';
import { seedRecipes } from '../db/seed-data.js';
import { createInMemoryFavoriteStore, type FavoriteStore } from '../favorites/favorite-store.js';
import { type CommentStore, createInMemoryCommentStore } from '../feedback/comment-store.js';
import { createInMemoryVoteStore, type VoteStore } from '../feedback/vote-store.js';
import type { GroupStore } from '../groups/group-store.js';
import { createInMemoryRecipesAndGroups } from '../groups/in-memory-recipes-and-groups.js';
import { R2Failure } from '../images/image-storage.js';
import { createPhotoLibrary, type PhotoLibrary } from '../images/photo-library.js';
import { createInMemoryUploadStore, type UploadStore } from '../images/upload-store.js';
import { createInMemoryMessageStore, type MessageStore } from '../messages/message-store.js';
import { createInMemoryRateLimiter, forwardedClientIp, systemClock } from '../rate-limit.js';
import type { RecipeStore } from '../store.js';
import { CookieJar, setCookies } from '../testing/cookies.js';
import { InMemoryImageStorage } from '../testing/in-memory-image-storage.js';
import { aCommentInput } from '../testing/comment-builder.js';
import { aCreateGroupInput } from '../testing/group-builder.js';
import {
  createGroup,
  groupPath,
  groupRecipesPath,
  groupsPath,
  invitationPreviewPath,
  issueLink,
  joinWith,
  jsonRequest,
} from '../testing/groups.js';
import {
  conversationListPath,
  conversationMessagesPath,
  openConversation,
  sendMessage,
  unreadMessagesPath,
} from '../testing/messages.js';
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
import { TEST_PHOTOS_BASE_URL } from '../testing/test-photos.js';
import { totpCodeFor } from '../testing/totp.js';
import { aCreateUploadInput, photoBytes } from '../testing/upload-builder.js';
import { eraseAccountData } from './account-erasure.js';
import { migratedPglite } from '../testing/pglite.js';

const DELETE_USER = '/api/auth/delete-user';
const SESSION_OPENED_AT = Date.UTC(2026, 10, 8, 12, 0, 0);
const MINUTE_MS = 60_000;

const ana = aTestUser();
const bob = aTestUser({
  name: 'Bob',
  email: 'bob@famille.example',
  password: 'cheval-batterie-agrafe',
});

const cleo = aTestUser({
  name: 'Cléo',
  email: 'cleo@famille.example',
  password: 'radis-velo-parapluie',
});

const demoIds = INITIAL_RECIPES.map((recipe) => recipe.id);
const [demo] = demoIds;
assert(demo, 'au moins une recette de démonstration');

const sorted = (ids: readonly string[]) => [...ids].sort((a, b) => a.localeCompare(b));

const RecipeIdsSchema = z.array(z.object({ id: z.string() }));
const CreatedRecipeSchema = z.object({ id: z.string() });
const GroupPageIdsSchema = z.object({ items: RecipeIdsSchema });
const FavoritesBodySchema = z.object({ recipeIds: z.array(z.string()) });
const TotpUriSchema = z.object({ totpURI: z.string().startsWith('otpauth://totp/') });
const ConversationIdsSchema = z.object({ items: z.array(z.looseObject({ id: z.string() })) });

interface DeletionHarness extends TestApp {
  readonly db: AppDatabase | null;
  readonly dispose: () => Promise<void>;
}

async function pgliteHarness(): Promise<DeletionHarness> {
  const client = await migratedPglite();
  const db = drizzle({ client, schema });
  await seedRecipes(db, INITIAL_RECIPES);
  const recipes = createDrizzleStore(db, (work) => db.transaction(work));
  const favorites = createDrizzleFavoriteStore(db);
  const feedback = drizzleFeedback(db);
  const groups = createDrizzleGroupStore(db, (work) => db.transaction(work));
  return {
    ...assemble(
      { kind: 'drizzle', db },
      { recipes, favorites, groups, messages: createDrizzleMessageStore(db), ...feedback },
    ),
    db,
    dispose: () => client.close(),
  };
}

function memoryHarness(): Promise<DeletionHarness> {
  const { store: recipes, groups } = createInMemoryRecipesAndGroups();
  const favorites = createInMemoryFavoriteStore(recipes);
  return Promise.resolve({
    ...assemble(
      { kind: 'memory' },
      {
        recipes,
        favorites,
        groups,
        messages: createInMemoryMessageStore(groups),
        ...memoryFeedback(recipes),
      },
    ),
    db: null,
    dispose: () => Promise.resolve(),
  });
}

interface AccountData {
  readonly recipes: RecipeStore;
  readonly favorites: FavoriteStore;
  readonly comments: CommentStore;
  readonly votes: VoteStore;
  readonly groups: GroupStore;
  readonly messages: MessageStore;
  readonly photos?: PhotoLibrary;
}

const memoryFeedback = (recipes: RecipeStore) => ({
  comments: createInMemoryCommentStore(recipes),
  votes: createInMemoryVoteStore(recipes),
});

const drizzleFeedback = (db: AppDatabase) => ({
  comments: createDrizzleCommentStore(db),
  votes: createDrizzleVoteStore(db),
});

function assemble(
  database: Parameters<typeof createAuth>[0]['database'],
  ports: AccountData,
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
    eraseAccountData: eraseAccountData({ ...ports, clock: systemClock }),
  });
  const app = createApp({
    store: ports.recipes,
    favorites: ports.favorites,
    votes: ports.votes,
    comments: ports.comments,
    groups: ports.groups,
    messages: ports.messages,
    importRecipe: () => Promise.reject(new Error('import hors sujet')),
    allowedOrigins: [TEST_ORIGIN],
    rateLimiter,
    clock: systemClock,
    clientIp: forwardedClientIp,
    securityLog,
    ready: () => Promise.resolve(),
    auth,
    photos: ports.photos,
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

async function shareWith(session: TestSession, groupId: string, title: string): Promise<string> {
  const res = await session.request(
    '/api/recipes',
    json({ ...aCreateRecipeInput({ title }), visibleTo: { kind: 'group', groupId } }),
  );
  assert(res.status === 201, `création pour le groupe refusée (${String(res.status)})`);
  return CreatedRecipeSchema.parse(await res.json()).id;
}

async function addFavorite(session: TestSession, recipeId: string): Promise<void> {
  const res = await session.request(`/api/me/favorites/${recipeId}`, { method: 'PUT' });
  assert(res.ok, `favori refusé (${String(res.status)})`);
}

async function comment(session: TestSession, recipeId: string, body: string): Promise<void> {
  const res = await session.request(
    `/api/recipes/${recipeId}/comments`,
    json(aCommentInput({ body })),
  );
  assert(res.status === 201, `commentaire refusé (${String(res.status)})`);
}

async function vote(session: TestSession, recipeId: string, value: 1 | -1): Promise<void> {
  const res = await session.request(`/api/recipes/${recipeId}/vote`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ value }),
  });
  assert(res.status === 200, `vote refusé (${String(res.status)})`);
}

async function commentBodiesOn({ app }: TestApp, recipeId: string) {
  const res = await app.request(`/api/recipes/${recipeId}/comments`);
  expect(res.status).toBe(200);
  return CommentPageSchema.parse(await res.json()).items.map((item) => item.body);
}

async function tallyOn(session: TestSession, recipeId: string) {
  const res = await session.request(`/api/recipes/${recipeId}/votes`);
  expect(res.status).toBe(200);
  return VoteTallySchema.parse(await res.json());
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

/** Ana fonde un groupe que rejoignent Bob puis Cléo, en garde un pour elle seule, et a rejoint celui de Bob. */
async function anaInThreeGroups(
  anaSession: TestSession,
  bobSession: TestSession,
  cleoSession: TestSession,
) {
  const family = await createGroup(anaSession, aCreateGroupInput({ name: 'Famille Martin' }));
  const familyLink = await issueLink(anaSession, family);
  await joinWith(bobSession, familyLink);
  await joinWith(cleoSession, familyLink);
  const aloneLink = await issueLink(
    anaSession,
    await createGroup(anaSession, aCreateGroupInput({ name: 'Carnet d’Ana' })),
  );
  const bobs = await createGroup(bobSession, aCreateGroupInput({ name: 'Amis du jeudi' }));
  await joinWith(anaSession, await issueLink(bobSession, bobs));
  return { family, aloneLink, bobs };
}

async function groupsOf(session: TestSession): Promise<unknown> {
  const res = await session.request(groupsPath);
  expect(res.status).toBe(200);
  return res.json();
}

const GroupDetailRolesSchema = z.object({
  viewerRole: z.string(),
  members: z.array(z.object({ name: z.string(), role: z.string() })),
  invitation: z.object({ expiresAt: z.string() }).nullable().optional(),
});

async function rolesIn(session: TestSession, groupId: string) {
  const res = await session.request(groupPath(groupId));
  expect(res.status).toBe(200);
  const { viewerRole, members, invitation } = GroupDetailRolesSchema.parse(await res.json());
  return {
    viewerRole,
    members: members.map(({ name, role }) => [name, role]),
    hasLink: invitation?.expiresAt !== undefined,
  };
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

  it('efface les commentaires et les votes de l’auteur, et les commentaires sous ses recettes, sans toucher à ceux d’un autre', async () => {
    const session = await openSession(harness, ana);
    const other = await openSession(harness, bob);
    const tarte = await publish(session, 'Tarte aux pommes');
    const gratin = await publish(other, 'Gratin de Bob');
    await comment(session, demo, 'Ana sur la démo');
    await comment(session, gratin, 'Ana sur le gratin');
    await comment(other, demo, 'Bob sur la démo');
    await comment(other, tarte, 'Bob sur la tarte');
    await vote(session, demo, 1);
    await vote(session, gratin, -1);
    await vote(other, demo, 1);

    const res = await deleteAccount(session, { password: ana.password });

    expect(res.status).toBe(200);
    expect(await commentBodiesOn(harness, demo)).toEqual(['Bob sur la démo']);
    expect(await commentBodiesOn(harness, gratin)).toEqual([]);
    expect((await harness.app.request(`/api/recipes/${tarte}/comments`)).status).toBe(404);
    expect(await tallyOn(other, demo)).toEqual({
      up: 1,
      down: 0,
      mine: 1,
      rating: { kind: 'new' },
    });
    expect(await tallyOn(other, gratin)).toEqual({
      up: 0,
      down: 0,
      mine: null,
      rating: { kind: 'new' },
    });
  });

  it('supprimer son compte transmet ses groupes au plus ancien membre et supprime ceux où il était seul, sans toucher aux groupes des autres', async () => {
    const session = await openSession(harness, ana);
    const other = await openSession(harness, bob);
    const third = await openSession(harness, cleo);
    const { family, aloneLink, bobs } = await anaInThreeGroups(session, other, third);

    const res = await deleteAccount(session, { password: ana.password });

    expect(res.status).toBe(200);
    expect(await groupsOf(other)).toEqual([
      { id: bobs, name: 'Amis du jeudi', memberCount: 1, role: 'owner' },
      { id: family, name: 'Famille Martin', memberCount: 2, role: 'owner' },
    ]);
    expect(await rolesIn(third, family)).toEqual({
      viewerRole: 'member',
      members: [
        ['Bob', 'owner'],
        ['Cléo', 'member'],
      ],
      hasLink: false,
    });
    expect(await rolesIn(other, bobs)).toEqual({
      viewerRole: 'owner',
      members: [['Bob', 'owner']],
      hasLink: true,
    });
    expect(
      (await third.request(invitationPreviewPath, jsonRequest('POST', { token: aloneLink })))
        .status,
    ).toBe(404);
  });

  it('supprimer son compte efface ses conversations pour les deux participants, sans toucher à celles des autres', async () => {
    const session = await openSession(harness, ana);
    const other = await openSession(harness, bob);
    const third = await openSession(harness, cleo);
    const family = await createGroup(session, aCreateGroupInput({ name: 'Famille Martin' }));
    const familyLink = await issueLink(session, family);
    await joinWith(other, familyLink);
    await joinWith(third, familyLink);
    const withCleo = await openConversation(session, third.userId);
    await sendMessage(session, withCleo, 'Ana à Cléo');
    await sendMessage(third, withCleo, 'Cléo à Ana');
    const between = await openConversation(other, third.userId);
    await sendMessage(other, between, 'Bob à Cléo');

    const res = await deleteAccount(session, { password: ana.password });

    expect(res.status).toBe(200);
    const listed = ConversationIdsSchema.parse(
      await (await third.request(conversationListPath())).json(),
    );
    expect(listed.items.map(({ id }) => id)).toEqual([between]);
    expect((await third.request(conversationMessagesPath(withCleo))).status).toBe(404);
    expect(await (await third.request(unreadMessagesPath)).json()).toEqual({
      count: 1,
      more: false,
    });
  });

  it('supprimer son compte d’autrice de recettes de groupe efface ses recettes et laisse au groupe transmis celle d’un autre membre', async () => {
    const session = await openSession(harness, ana);
    const other = await openSession(harness, bob);
    const family = await createGroup(session, aCreateGroupInput({ name: 'Famille Martin' }));
    await joinWith(other, await issueLink(session, family));
    const anaRecipe = await shareWith(session, family, 'Gratin d’Ana');
    const bobRecipe = await shareWith(other, family, 'Quiche de Bob');

    const res = await deleteAccount(session, { password: ana.password });

    expect(res.status).toBe(200);
    expect((await other.request(`/api/recipes/${anaRecipe}`)).status).toBe(404);
    const page = await other.request(groupRecipesPath(family));
    expect(page.status).toBe(200);
    expect(GroupPageIdsSchema.parse(await page.json()).items.map(({ id }) => id)).toEqual([
      bobRecipe,
    ]);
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

  it('efface ses adhésions et les groupes où il était seul, garde ceux qu’il transmet', async () => {
    const session = await openSession(harness, ana);
    const other = await openSession(harness, bob);
    const third = await openSession(harness, cleo);
    const { family, bobs } = await anaInThreeGroups(session, other, third);

    const res = await deleteAccount(session, { password: ana.password });

    expect(res.status).toBe(200);
    expect(
      await db.select({ id: schema.groups.id }).from(schema.groups).orderBy(schema.groups.name),
    ).toEqual([{ id: bobs }, { id: family }]);
    expect(
      await db
        .select({ groupId: schema.groupMembers.groupId, role: schema.groupMembers.role })
        .from(schema.groupMembers)
        .where(eq(schema.groupMembers.userId, other.userId))
        .orderBy(schema.groupMembers.seq),
    ).toEqual([
      { groupId: family, role: 'owner' },
      { groupId: bobs, role: 'owner' },
    ]);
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

class ObservedImageStorage extends InMemoryImageStorage {
  failsOn: ((key: string) => boolean) | null = null;
  maxDeletesInFlight = 0;
  private deletesInFlight = 0;

  override async delete(key: string): Promise<void> {
    if (this.failsOn?.(key)) throw new R2Failure('R2 delete : statut 503', { status: 503 });
    this.deletesInFlight += 1;
    this.maxDeletesInFlight = Math.max(this.maxDeletesInFlight, this.deletesInFlight);
    try {
      await new Promise<void>((resolve) => setImmediate(resolve));
      await super.delete(key);
    } finally {
      this.deletesInFlight -= 1;
    }
  }
}

interface PhotoDeletionHarness extends DeletionHarness {
  readonly storage: ObservedImageStorage;
  readonly uploads: UploadStore;
}

function withPhotoLibrary(
  database: Parameters<typeof createAuth>[0]['database'],
  stores: Omit<AccountData, 'photos'>,
  uploads: UploadStore,
) {
  const storage = new ObservedImageStorage();
  const photos = createPhotoLibrary({
    storage,
    uploads,
    clock: systemClock,
    publicBaseUrl: TEST_PHOTOS_BASE_URL,
  });
  return { ...assemble(database, { ...stores, photos }), storage, uploads };
}

const photoHarnesses: Record<string, () => Promise<PhotoDeletionHarness>> = {
  mémoire: () => {
    const { store: recipes, groups } = createInMemoryRecipesAndGroups();
    const favorites = createInMemoryFavoriteStore(recipes);
    return Promise.resolve({
      ...withPhotoLibrary(
        { kind: 'memory' },
        {
          recipes,
          favorites,
          groups,
          messages: createInMemoryMessageStore(groups),
          ...memoryFeedback(recipes),
        },
        createInMemoryUploadStore(),
      ),
      db: null,
      dispose: () => Promise.resolve(),
    });
  },
  'Postgres (Drizzle + migrations)': async () => {
    const client = await migratedPglite();
    const db = drizzle({ client, schema });
    await seedRecipes(db, INITIAL_RECIPES);
    return {
      ...withPhotoLibrary(
        { kind: 'drizzle', db },
        {
          recipes: createDrizzleStore(db, (work) => db.transaction(work)),
          favorites: createDrizzleFavoriteStore(db),
          groups: createDrizzleGroupStore(db, (work) => db.transaction(work)),
          messages: createDrizzleMessageStore(db),
          ...drizzleFeedback(db),
        },
        createDrizzleUploadStore(db),
      ),
      db,
      dispose: () => client.close(),
    };
  },
};

describe.each(Object.entries(photoHarnesses))(
  'Suppression du compte avec ses photos — %s',
  (_name, makeHarness) => {
    let harness: PhotoDeletionHarness;

    beforeEach(async () => {
      harness = await makeHarness();
    });

    afterEach(async () => {
      vi.restoreAllMocks();
      await harness.dispose();
    });

    const sendPhoto = async (
      member: TestSession,
      purpose: UploadPurpose,
      { deposited = true }: { readonly deposited?: boolean } = {},
    ) => {
      const bytes = photoBytes('webp', purpose === 'avatar' ? 100_000 : 245_760);
      const res = await member.request(
        '/api/uploads',
        json(aCreateUploadInput({ purpose, size: bytes.byteLength })),
      );
      assert(res.status === 201, `autorisation refusée (${String(res.status)})`);
      const ticket = UploadTicketSchema.parse(await res.json());
      if (deposited) {
        assert(harness.storage.receiveBrowserPut(ticket, bytes) === 'stored', 'dépôt refusé');
      }
      return ticket;
    };

    const publishWithPhoto = async (member: TestSession, title: string) => {
      const ticket = await sendPhoto(member, 'recipe');
      const res = await member.request(
        '/api/recipes',
        json(aCreateRecipeInput({ title, imageUrl: ticket.publicUrl })),
      );
      assert(res.status === 201, `création refusée (${String(res.status)})`);
      return { ticket, recipeId: CreatedRecipeSchema.parse(await res.json()).id };
    };

    const setAvatar = async (member: TestSession) => {
      const ticket = await sendPhoto(member, 'avatar');
      const res = await member.request('/api/me/avatar', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ uploadId: ticket.id }),
      });
      assert(res.status === 204, `photo de profil refusée (${String(res.status)})`);
      return ticket;
    };

    const ticketsOf = async (member: TestSession) =>
      (await harness.uploads.listOwnedBy(UserIdSchema.parse(member.userId)))
        .map((upload) => [upload.id, upload.status])
        .sort(([a = ''], [b = '']) => a.localeCompare(b));

    it('efface avec le compte ses photos de recette, sa photo de profil et ses envois en attente, sans toucher aux photos d’un autre membre', async () => {
      const session = await openSession(harness, ana);
      const other = await openSession(harness, bob);
      await publishWithPhoto(session, 'Tarte aux pommes');
      await setAvatar(session);
      const deposited = await sendPhoto(session, 'recipe');
      await sendPhoto(session, 'recipe', { deposited: false });
      const bobRecipe = await publishWithPhoto(other, 'Gratin de Bob');
      const bobAvatar = await setAvatar(other);
      assert(harness.storage.keys.includes(`tmp/${deposited.id}`), 'envoi en attente déposé');

      const res = await deleteAccount(session, { password: ana.password });

      expect(res.status).toBe(200);
      expect(harness.storage.keys).toEqual(
        sorted([`avatars/${bobAvatar.id}.webp`, `recipes/${bobRecipe.ticket.id}.webp`]),
      );
      expect(await ticketsOf(session)).toEqual([]);
      expect(await ticketsOf(other)).toEqual(
        sorted([bobAvatar.id, bobRecipe.ticket.id]).map((id) => [id, 'attached']),
      );
    });

    it('refuse la suppression quand R2 est en panne en gardant le compte et ses recettes, puis la termine à la demande suivante', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const session = await openSession(harness, ana);
      const { recipeId } = await publishWithPhoto(session, 'Tarte aux pommes');
      await setAvatar(session);
      await sendPhoto(session, 'recipe');
      harness.storage.failsOn = (key) => key.startsWith('avatars/');

      const failed = await deleteAccount(session, { password: ana.password });

      expect(failed.status).toBe(500);
      expect(await sessionEmailOf(harness, session.cookie)).toBe(ana.email);
      expect(await signInStatus(harness)).toBe(200);
      expect(await catalogueIds(harness)).toEqual(sorted([...demoIds, recipeId]));

      harness.storage.failsOn = null;
      const retried = await deleteAccount(session, { password: ana.password });

      expect(retried.status).toBe(200);
      expect(await sessionEmailOf(harness, session.cookie)).toBeNull();
      expect(harness.storage.keys).toEqual([]);
      expect(await ticketsOf(session)).toEqual([]);
      expect(await catalogueIds(harness)).toEqual(sorted(demoIds));
    });

    it('efface avec le compte la photo d’une recette et celle de sa copie dans un groupe', async () => {
      const session = await openSession(harness, ana);
      const family = await createGroup(session, aCreateGroupInput({ name: 'Famille Martin' }));
      const { recipeId } = await publishWithPhoto(session, 'Tarte aux pommes');
      const copied = await session.request(
        `/api/recipes/${recipeId}/copies`,
        json({ groupId: family }),
      );
      assert(copied.status === 201, `copie refusée (${String(copied.status)})`);
      expect(harness.storage.keys).toHaveLength(2);

      const res = await deleteAccount(session, { password: ana.password });

      expect(res.status).toBe(200);
      expect(harness.storage.keys).toEqual([]);
      expect(await ticketsOf(session)).toEqual([]);
    });

    it('efface avec le compte la copie d’une démonstration, sans toucher à la démonstration ni au stockage', async () => {
      const session = await openSession(harness, cleo);
      const family = await createGroup(session, aCreateGroupInput({ name: 'Famille Martin' }));
      const demoBefore: unknown = await (await harness.app.request(`/api/recipes/${demo}`)).json();
      const copied = await session.request(
        `/api/recipes/${demo}/copies`,
        json({ groupId: family }),
      );
      assert(copied.status === 201, `copie refusée (${String(copied.status)})`);
      const operations = harness.storage.operations.length;

      const res = await deleteAccount(session, { password: cleo.password });

      expect(res.status).toBe(200);
      expect(await catalogueIds(harness)).toEqual(sorted(demoIds));
      expect(await (await harness.app.request(`/api/recipes/${demo}`)).json()).toEqual(demoBefore);
      expect(harness.storage.operations.slice(operations)).toEqual([]);
    });

    it('supprime les photos du compte dix à la fois au plus', async () => {
      const session = await openSession(harness, ana);
      for (const title of ['Tarte aux pommes', 'Soupe au pistou', 'Gratin dauphinois']) {
        await publishWithPhoto(session, title);
      }
      for (let i = 0; i < 10; i++) await sendPhoto(session, 'recipe');
      harness.storage.maxDeletesInFlight = 0;

      const res = await deleteAccount(session, { password: ana.password });

      expect(res.status).toBe(200);
      expect(harness.storage.keys).toEqual([]);
      expect(harness.storage.maxDeletesInFlight).toBe(10);
    });
  },
);
