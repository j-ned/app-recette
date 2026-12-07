import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { afterEach, assert, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes.js';
import { CommentPageSchema } from '../../src/app/core/models/recipe-comment.model.js';
import { VoteTallySchema } from '../../src/app/core/models/recipe-vote.model.js';
import { GetSessionResponseSchema } from '../../src/app/core/models/session.model.js';
import { type UploadPurpose, UploadTicketSchema } from '../../src/app/core/models/upload.model.js';
import { eraseAccountData } from '../account/account-erasure.js';
import { createDrizzleCommentStore } from '../db/drizzle-comment-store.js';
import { createDrizzleFavoriteStore } from '../db/drizzle-favorite-store.js';
import { createDrizzleGroupStore } from '../db/drizzle-group-store.js';
import { createDrizzleMessageStore } from '../db/drizzle-message-store.js';
import { createDrizzleStore } from '../db/drizzle-store.js';
import { createDrizzleUploadStore } from '../db/drizzle-upload-store.js';
import { createDrizzleVoteStore } from '../db/drizzle-vote-store.js';
import * as schema from '../db/schema.js';
import { seedRecipes } from '../db/seed-data.js';
import { R2Failure } from '../images/image-storage.js';
import { createPhotoLibrary } from '../images/photo-library.js';
import { type Clock, systemClock } from '../rate-limit.js';
import { type AdminScene, anAdminUser, openAdminSession } from '../testing/admin.js';
import { aCommentInput } from '../testing/comment-builder.js';
import { CookieJar } from '../testing/cookies.js';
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
import { InMemoryImageStorage } from '../testing/in-memory-image-storage.js';
import { migratedPglite } from '../testing/pglite.js';
import {
  conversationListPath,
  conversationMessagesPath,
  openConversation,
  sendMessage,
} from '../testing/messages.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import {
  aTestUser,
  browserRequest,
  openSession,
  type TestSession,
  type TestUser,
} from '../testing/session.js';
import { buildTestApp } from '../testing/test-app.js';
import { TEST_PHOTOS_BASE_URL } from '../testing/test-photos.js';
import { totpCodeFor } from '../testing/totp.js';
import { aCreateUploadInput, photoBytes } from '../testing/upload-builder.js';

const NOW = Date.UTC(2026, 10, 8, 12, 0, 0);
const AT = '2026-11-08T12:00:00.000Z';
const frozenClock: Clock = { now: () => NOW };

const BOB = aTestUser({ name: 'Bob', email: 'bob@famille.example' });
const CARL = aTestUser({
  name: 'Carl',
  email: 'carl@famille.example',
  password: 'pain-perdu-du-matin',
});
const DORA = aTestUser({
  name: 'Dora',
  email: 'dora@famille.example',
  password: 'radis-velo-parapluie',
});
const EVE = anAdminUser({ name: 'Eve', email: 'eve@famille.example' });

const demoIds = INITIAL_RECIPES.map((recipe) => recipe.id);
const demo = demoIds[0] ?? assert.fail('au moins une recette de démonstration');

const sorted = (ids: readonly string[]) => [...ids].sort((a, b) => a.localeCompare(b));

const CreatedRecipeSchema = z.object({ id: z.string() });
const RecipeIdsSchema = z.array(z.object({ id: z.string() }));
const GroupPageIdsSchema = z.object({ items: RecipeIdsSchema });
const FavoritesBodySchema = z.object({ recipeIds: z.array(z.string()) });
const TotpUriSchema = z.object({ totpURI: z.string().startsWith('otpauth://totp/') });
const ConversationIdsSchema = z.object({ items: z.array(z.looseObject({ id: z.string() })) });

class OutageImageStorage extends InMemoryImageStorage {
  failing = false;

  override async delete(key: string): Promise<void> {
    if (this.failing) throw new R2Failure('R2 delete : statut 503', { status: 503 });
    await super.delete(key);
  }
}

interface ErasureScene extends AdminScene {
  readonly storage: OutageImageStorage;
}

/** Application complète sur Postgres, effacement des données composé comme en production. */
async function erasureScene(): Promise<ErasureScene> {
  const client = await migratedPglite();
  const db = drizzle({ client, schema });
  await seedRecipes(db, INITIAL_RECIPES);
  const recipes = createDrizzleStore(db, (work) => db.transaction(work));
  const favorites = createDrizzleFavoriteStore(db);
  const comments = createDrizzleCommentStore(db);
  const votes = createDrizzleVoteStore(db);
  const groups = createDrizzleGroupStore(db, (work) => db.transaction(work));
  const messages = createDrizzleMessageStore(db);
  const storage = new OutageImageStorage();
  const photos = createPhotoLibrary({
    storage,
    uploads: createDrizzleUploadStore(db),
    clock: systemClock,
    publicBaseUrl: TEST_PHOTOS_BASE_URL,
  });
  const testApp = buildTestApp(
    { store: recipes, favorites, comments, votes, photos, groups, messages, clock: frozenClock },
    {
      database: { kind: 'drizzle', db },
      eraseAccountData: eraseAccountData({
        recipes,
        favorites,
        comments,
        votes,
        photos,
        groups,
        messages,
        clock: frozenClock,
      }),
    },
  );
  return { ...testApp, db, storage, dispose: () => client.close() };
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const deleteAccount = (admin: TestSession, id: string) =>
  admin.request(`/api/admin/accounts/${encodeURIComponent(id)}`, { method: 'DELETE' });

async function problemOf(res: Response) {
  const body: unknown = await res.json();
  return {
    status: res.status,
    problemJson: res.headers.get('content-type')?.includes('application/problem+json') ?? false,
    body,
  };
}

async function sessionEmailOf(scene: ErasureScene, cookie: string) {
  const res = await scene.app.request('/api/auth/get-session', { headers: { cookie } });
  return GetSessionResponseSchema.parse(await res.json())?.user.email;
}

const signInStatus = async (scene: ErasureScene, user: TestUser) =>
  (
    await scene.app.request(
      '/api/auth/sign-in/email',
      json('POST', { email: user.email, password: user.password }),
    )
  ).status;

async function publish(member: TestSession, title: string, imageUrl?: string): Promise<string> {
  const input = aCreateRecipeInput(imageUrl === undefined ? { title } : { title, imageUrl });
  const res = await member.request('/api/recipes', json('POST', input));
  assert(res.status === 201, `création refusée (${String(res.status)})`);
  return CreatedRecipeSchema.parse(await res.json()).id;
}

async function shareWith(member: TestSession, groupId: string, title: string): Promise<string> {
  const res = await member.request(
    '/api/recipes',
    json('POST', { ...aCreateRecipeInput({ title }), visibleTo: { kind: 'group', groupId } }),
  );
  assert(res.status === 201, `création pour le groupe refusée (${String(res.status)})`);
  return CreatedRecipeSchema.parse(await res.json()).id;
}

async function addFavorite(member: TestSession, recipeId: string): Promise<void> {
  const res = await member.request(`/api/me/favorites/${recipeId}`, { method: 'PUT' });
  assert(res.ok, `favori refusé (${String(res.status)})`);
}

async function comment(member: TestSession, recipeId: string, body: string): Promise<void> {
  const res = await member.request(
    `/api/recipes/${recipeId}/comments`,
    json('POST', aCommentInput({ body })),
  );
  assert(res.status === 201, `commentaire refusé (${String(res.status)})`);
}

async function vote(member: TestSession, recipeId: string, value: 1 | -1): Promise<void> {
  const res = await member.request(`/api/recipes/${recipeId}/vote`, json('PUT', { value }));
  assert(res.status === 200, `vote refusé (${String(res.status)})`);
}

async function sendPhoto(scene: ErasureScene, member: TestSession, purpose: UploadPurpose) {
  const bytes = photoBytes('webp', purpose === 'avatar' ? 100_000 : 245_760);
  const res = await member.request(
    '/api/uploads',
    json('POST', aCreateUploadInput({ purpose, size: bytes.byteLength })),
  );
  assert(res.status === 201, `autorisation refusée (${String(res.status)})`);
  const ticket = UploadTicketSchema.parse(await res.json());
  assert(scene.storage.receiveBrowserPut(ticket, bytes) === 'stored', 'dépôt refusé');
  return ticket;
}

async function setAvatar(scene: ErasureScene, member: TestSession) {
  const ticket = await sendPhoto(scene, member, 'avatar');
  const res = await member.request('/api/me/avatar', json('PUT', { uploadId: ticket.id }));
  assert(res.status === 204, `photo de profil refusée (${String(res.status)})`);
  return ticket;
}

/** Active la 2FA depuis une session neuve, ce qui ferme les sessions antérieures du compte. */
async function enableTwoFactor(scene: ErasureScene, user: TestUser): Promise<string> {
  const jar = await passwordSignIn(scene, user);
  const enable = await postFrom(scene, jar, '/api/auth/two-factor/enable', {
    password: user.password,
  });
  assert(enable.status === 200, `activation refusée (${String(enable.status)})`);
  const { totpURI } = TotpUriSchema.parse(await enable.json());
  const confirm = await postFrom(scene, jar, '/api/auth/two-factor/verify-totp', {
    code: totpCodeFor(totpURI),
  });
  assert(confirm.status === 200, `confirmation refusée (${String(confirm.status)})`);
  return totpURI;
}

async function passwordSignIn(scene: ErasureScene, user: TestUser): Promise<CookieJar> {
  const jar = new CookieJar();
  jar.store(
    await scene.app.request(
      '/api/auth/sign-in/email',
      json('POST', { email: user.email, password: user.password }),
    ),
  );
  return jar;
}

async function postFrom(scene: ErasureScene, jar: CookieJar, path: string, body: unknown) {
  const res = await scene.app.request(
    path,
    browserRequest(json('POST', body), { cookie: jar.header() }),
  );
  jar.store(res);
  return res;
}

/** Une seconde session, ouverte en passant le défi du second facteur. */
async function openSecondSession(scene: ErasureScene, user: TestUser, totpURI: string) {
  const jar = await passwordSignIn(scene, user);
  const passed = await postFrom(scene, jar, '/api/auth/two-factor/verify-totp', {
    code: totpCodeFor(totpURI),
  });
  assert(passed.status === 200, `second facteur refusé (${String(passed.status)})`);
}

/** Bob et Carl publient, commentent, votent et mettent en favori chez eux et l’un chez l’autre. */
async function twoActiveMembers(scene: ErasureScene) {
  const bob = await openSession(scene, BOB);
  const carl = await openSession(scene, CARL);
  const bobPhoto = await sendPhoto(scene, bob, 'recipe');
  const tarte = await publish(bob, 'Tarte de Bob', bobPhoto.publicUrl);
  await setAvatar(scene, bob);
  await sendPhoto(scene, bob, 'recipe');
  const carlPhoto = await sendPhoto(scene, carl, 'recipe');
  const gratin = await publish(carl, 'Gratin de Carl', carlPhoto.publicUrl);
  const carlAvatar = await setAvatar(scene, carl);
  await addFavorite(bob, demo);
  await addFavorite(bob, gratin);
  await addFavorite(carl, demo);
  await addFavorite(carl, tarte);
  await comment(bob, demo, 'Bob sur la démo');
  await comment(bob, gratin, 'Bob sur le gratin');
  await comment(carl, demo, 'Carl sur la démo');
  await comment(carl, tarte, 'Carl sur la tarte');
  await vote(bob, demo, 1);
  await vote(bob, gratin, -1);
  await vote(carl, demo, 1);
  await openSecondSession(scene, BOB, await enableTwoFactor(scene, BOB));
  return {
    bob,
    carl,
    tarte,
    gratin,
    carlKeys: sorted([`avatars/${carlAvatar.id}.webp`, `recipes/${carlPhoto.id}.webp`]),
  };
}

function rowsOf(scene: ErasureScene, userId: string) {
  const { db } = scene;
  return Promise.all([
    db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, userId)),
    db
      .select({ id: schema.sessions.id })
      .from(schema.sessions)
      .where(eq(schema.sessions.userId, userId)),
    db
      .select({ id: schema.accounts.id })
      .from(schema.accounts)
      .where(eq(schema.accounts.userId, userId)),
    db
      .select({ id: schema.twoFactors.id })
      .from(schema.twoFactors)
      .where(eq(schema.twoFactors.userId, userId)),
    db
      .select({ id: schema.recipes.id })
      .from(schema.recipes)
      .where(eq(schema.recipes.ownerId, userId)),
    db
      .select({ id: schema.favorites.recipeId })
      .from(schema.favorites)
      .where(eq(schema.favorites.userId, userId)),
    db
      .select({ id: schema.recipeComments.id })
      .from(schema.recipeComments)
      .where(eq(schema.recipeComments.authorId, userId)),
    db
      .select({ id: schema.recipeVotes.recipeId })
      .from(schema.recipeVotes)
      .where(eq(schema.recipeVotes.userId, userId)),
    db
      .select({ id: schema.uploads.id })
      .from(schema.uploads)
      .where(eq(schema.uploads.ownerId, userId)),
  ]).then(
    ([users, sessions, accounts, twoFactors, recipes, favorites, comments, votes, uploads]) => ({
      users: users.length,
      sessions: sessions.length,
      accounts: accounts.length,
      twoFactors: twoFactors.length,
      recipes: recipes.length,
      favorites: favorites.length,
      comments: comments.length,
      votes: votes.length,
      uploads: uploads.length,
    }),
  );
}

async function catalogueIds(scene: ErasureScene) {
  const res = await scene.app.request('/api/recipes');
  expect(res.status).toBe(200);
  return sorted(RecipeIdsSchema.parse(await res.json()).map((recipe) => recipe.id));
}

async function commentBodiesOn(scene: ErasureScene, recipeId: string) {
  const res = await scene.app.request(`/api/recipes/${recipeId}/comments`);
  expect(res.status).toBe(200);
  return CommentPageSchema.parse(await res.json()).items.map((item) => item.body);
}

async function favoritesOf(member: TestSession) {
  const res = await member.request('/api/me/favorites');
  expect(res.status).toBe(200);
  return sorted(FavoritesBodySchema.parse(await res.json()).recipeIds);
}

async function tallyOn(member: TestSession, recipeId: string) {
  const res = await member.request(`/api/recipes/${recipeId}/votes`);
  expect(res.status).toBe(200);
  return VoteTallySchema.parse(await res.json());
}

describe('DELETE /api/admin/accounts/:id — supprimer un compte', () => {
  let scene: ErasureScene;
  let admin: TestSession;

  beforeEach(async () => {
    scene = await erasureScene();
    admin = await openAdminSession(scene);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await scene.dispose();
  });

  it('efface le compte, ses sessions, comptes liés, 2FA, recettes, favoris, commentaires, votes et envois', async () => {
    const { bob } = await twoActiveMembers(scene);
    expect(await rowsOf(scene, bob.userId)).toEqual({
      users: 1,
      sessions: 2,
      accounts: 1,
      twoFactors: 1,
      recipes: 1,
      favorites: 2,
      comments: 2,
      votes: 2,
      uploads: 3,
    });

    const res = await deleteAccount(admin, bob.userId);

    expect(res.status).toBe(204);
    expect(await rowsOf(scene, bob.userId)).toEqual({
      users: 0,
      sessions: 0,
      accounts: 0,
      twoFactors: 0,
      recipes: 0,
      favorites: 0,
      comments: 0,
      votes: 0,
      uploads: 0,
    });
  });

  it('efface ses photos hébergées, de recette, de profil et en attente, sans toucher à celles d’un autre', async () => {
    const { bob, carlKeys } = await twoActiveMembers(scene);
    expect(scene.storage.keys).toHaveLength(5);

    const res = await deleteAccount(admin, bob.userId);

    expect(res.status).toBe(204);
    expect(scene.storage.keys).toEqual(carlKeys);
  });

  it('efface la photo d’une recette et celle de sa copie dans un groupe', async () => {
    const bob = await openSession(scene, BOB);
    const family = await createGroup(bob, aCreateGroupInput({ name: 'Famille Martin' }));
    const photo = await sendPhoto(scene, bob, 'recipe');
    const tarte = await publish(bob, 'Tarte de Bob', photo.publicUrl);
    const copied = await bob.request(
      `/api/recipes/${tarte}/copies`,
      json('POST', { groupId: family }),
    );
    assert(copied.status === 201, `copie refusée (${String(copied.status)})`);
    expect(scene.storage.keys).toHaveLength(2);

    const res = await deleteAccount(admin, bob.userId);

    expect(res.status).toBe(204);
    expect(scene.storage.keys).toEqual([]);
    expect((await rowsOf(scene, bob.userId)).uploads).toBe(0);
  });

  it('garde les recettes de démonstration et les contenus d’un autre compte, et retire ceux posés sous ses recettes', async () => {
    const { bob, carl, tarte, gratin } = await twoActiveMembers(scene);

    await deleteAccount(admin, bob.userId);

    expect(await catalogueIds(scene)).toEqual(sorted([...demoIds, gratin]));
    expect(await favoritesOf(carl)).toEqual([demo]);
    expect(await commentBodiesOn(scene, demo)).toEqual(['Carl sur la démo']);
    expect(await commentBodiesOn(scene, gratin)).toEqual([]);
    expect((await scene.app.request(`/api/recipes/${tarte}/comments`)).status).toBe(404);
    expect(await tallyOn(carl, demo)).toEqual({ up: 1, down: 0, mine: 1, rating: { kind: 'new' } });
    expect(await tallyOn(carl, gratin)).toEqual({
      up: 0,
      down: 0,
      mine: null,
      rating: { kind: 'new' },
    });
    expect(await sessionEmailOf(scene, carl.cookie)).toBe(CARL.email);
    expect(await sessionEmailOf(scene, admin.cookie)).toBe(admin.email);
    expect(await rowsOf(scene, carl.userId)).toMatchObject({ users: 1, recipes: 1, uploads: 2 });
  });

  it('transmet les groupes du compte supprimé au plus ancien membre et supprime ceux où il était seul, sans toucher aux groupes des autres', async () => {
    const bob = await openSession(scene, BOB);
    const carl = await openSession(scene, CARL);
    const dora = await openSession(scene, DORA);
    const family = await createGroup(bob, aCreateGroupInput({ name: 'Famille Martin' }));
    const familyLink = await issueLink(bob, family);
    await joinWith(carl, familyLink);
    await joinWith(dora, familyLink);
    const aloneLink = await issueLink(
      bob,
      await createGroup(bob, aCreateGroupInput({ name: 'Carnet de Bob' })),
    );
    const carls = await createGroup(carl, aCreateGroupInput({ name: 'Amis du jeudi' }));
    await joinWith(bob, await issueLink(carl, carls));

    const res = await deleteAccount(admin, bob.userId);

    expect(res.status).toBe(204);
    const carlsList = await carl.request(groupsPath);
    expect(await carlsList.json()).toEqual([
      { id: carls, name: 'Amis du jeudi', memberCount: 1, role: 'owner' },
      { id: family, name: 'Famille Martin', memberCount: 2, role: 'owner' },
    ]);
    const familyDetail = await dora.request(groupPath(family));
    expect(await familyDetail.json()).toEqual({
      viewerRole: 'member',
      id: family,
      name: 'Famille Martin',
      description: 'Les recettes du dimanche',
      members: [
        { id: carl.userId, name: 'Carl', role: 'owner', joinedAt: AT, isViewer: false },
        { id: dora.userId, name: 'Dora', role: 'member', joinedAt: AT, isViewer: true },
      ],
    });
    const carlsDetail = await carl.request(groupPath(carls));
    expect(await carlsDetail.json()).toMatchObject({
      members: [{ id: carl.userId, role: 'owner' }],
      invitation: { expiresAt: new Date(NOW + 7 * 86_400_000).toISOString() },
    });
    expect(
      await scene.db
        .select({ id: schema.groups.id })
        .from(schema.groups)
        .orderBy(schema.groups.name),
    ).toEqual([{ id: carls }, { id: family }]);
    expect(
      (await dora.request(invitationPreviewPath, jsonRequest('POST', { token: aloneLink }))).status,
    ).toBe(404);
  });

  it('efface un auteur de recettes de groupe et laisse au groupe transmis celle d’un autre membre', async () => {
    const bob = await openSession(scene, BOB);
    const carl = await openSession(scene, CARL);
    const family = await createGroup(bob, aCreateGroupInput({ name: 'Famille Martin' }));
    await joinWith(carl, await issueLink(bob, family));
    const bobRecipe = await shareWith(bob, family, 'Gratin de Bob');
    const carlRecipe = await shareWith(carl, family, 'Quiche de Carl');

    const res = await deleteAccount(admin, bob.userId);

    expect(res.status).toBe(204);
    expect((await carl.request(`/api/recipes/${bobRecipe}`)).status).toBe(404);
    const page = await carl.request(groupRecipesPath(family));
    expect(page.status).toBe(200);
    expect(GroupPageIdsSchema.parse(await page.json()).items.map(({ id }) => id)).toEqual([
      carlRecipe,
    ]);
  });

  it('efface les conversations du compte supprimé pour les deux participants, sans toucher à celles des autres', async () => {
    const bob = await openSession(scene, BOB);
    const carl = await openSession(scene, CARL);
    const dora = await openSession(scene, DORA);
    const family = await createGroup(bob, aCreateGroupInput({ name: 'Famille Martin' }));
    const familyLink = await issueLink(bob, family);
    await joinWith(carl, familyLink);
    await joinWith(dora, familyLink);
    const withCarl = await openConversation(bob, carl.userId);
    await sendMessage(bob, withCarl, 'Bob à Carl');
    await sendMessage(carl, withCarl, 'Carl à Bob');
    const between = await openConversation(carl, dora.userId);
    await sendMessage(dora, between, 'Dora à Carl');

    const res = await deleteAccount(admin, bob.userId);

    expect(res.status).toBe(204);
    const listed = ConversationIdsSchema.parse(
      await (await carl.request(conversationListPath())).json(),
    );
    expect(listed.items.map(({ id }) => id)).toEqual([between]);
    expect((await carl.request(conversationMessagesPath(withCarl))).status).toBe(404);
    expect(
      await scene.db.select({ id: schema.conversations.id }).from(schema.conversations),
    ).toEqual([{ id: between }]);
    expect(
      await scene.db
        .select({ conversationId: schema.messages.conversationId, body: schema.messages.body })
        .from(schema.messages),
    ).toEqual([{ conversationId: between, body: 'Dora à Carl' }]);
  });

  it('déconnecte le compte supprimé, qui ne peut plus se connecter', async () => {
    const bob = await openSession(scene, BOB);
    expect(await signInStatus(scene, BOB)).toBe(200);

    await deleteAccount(admin, bob.userId);

    expect(await sessionEmailOf(scene, bob.cookie)).toBeUndefined();
    expect(await signInStatus(scene, BOB)).toBe(401);
  });

  it('refuse 403 SELF_TARGET de supprimer son propre compte, sans rien effacer', async () => {
    const res = await deleteAccount(admin, admin.userId);

    expect(await problemOf(res)).toMatchObject({
      status: 403,
      problemJson: true,
      body: {
        status: 403,
        code: 'SELF_TARGET',
        title: 'Action impossible sur votre propre compte',
      },
    });
    expect(await sessionEmailOf(scene, admin.cookie)).toBe(admin.email);
    expect(await rowsOf(scene, admin.userId)).toMatchObject({ users: 1, sessions: 1 });
  });

  it('refuse 403 ADMIN_TARGET de supprimer un autre admin, sans rien effacer', async () => {
    const eve = await openAdminSession(scene, EVE);
    const recipe = await publish(eve, 'Soupe d’Eve');

    const res = await deleteAccount(admin, eve.userId);

    expect(await problemOf(res)).toMatchObject({
      status: 403,
      problemJson: true,
      body: {
        status: 403,
        code: 'ADMIN_TARGET',
        title: 'Action impossible sur un compte administrateur',
      },
    });
    expect(await sessionEmailOf(scene, eve.cookie)).toBe(EVE.email);
    expect(await catalogueIds(scene)).toEqual(sorted([...demoIds, recipe]));
  });

  it('refuse 404 un compte inconnu, refus journalisé', async () => {
    const res = await deleteAccount(admin, 'compte-inconnu');

    expect(await problemOf(res)).toMatchObject({
      status: 404,
      problemJson: true,
      body: { status: 404 },
    });
    expect(scene.securityLog.events.at(-1)).toEqual({
      action: 'admin-account-delete',
      outcome: 'refused',
      actorId: admin.userId,
      targetId: 'compte-inconnu',
      at: AT,
    });
  });

  it('journalise la suppression avec acteur et cible, puis refuse 404 un compte déjà supprimé', async () => {
    const bob = await openSession(scene, BOB);
    const start = scene.securityLog.events.length;

    const first = await deleteAccount(admin, bob.userId);
    const again = await deleteAccount(admin, bob.userId);

    expect(first.status).toBe(204);
    expect(await problemOf(again)).toMatchObject({ status: 404, problemJson: true });
    const event = { action: 'admin-account-delete', actorId: admin.userId, targetId: bob.userId };
    expect(scene.securityLog.events.slice(start)).toEqual([
      { ...event, outcome: 'succeeded', at: AT },
      { ...event, outcome: 'refused', at: AT },
    ]);
  });

  it('garde le compte entier quand le stockage des photos est en panne, puis le supprime à la demande suivante', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const bob = await openSession(scene, BOB);
    const photo = await sendPhoto(scene, bob, 'recipe');
    const tarte = await publish(bob, 'Tarte de Bob', photo.publicUrl);
    scene.storage.failing = true;

    const failed = await deleteAccount(admin, bob.userId);

    expect(failed.status).toBe(500);
    expect(await sessionEmailOf(scene, bob.cookie)).toBe(BOB.email);
    expect(await catalogueIds(scene)).toEqual(sorted([...demoIds, tarte]));

    scene.storage.failing = false;
    const retried = await deleteAccount(admin, bob.userId);

    expect(retried.status).toBe(204);
    expect(scene.storage.keys).toEqual([]);
    expect(await rowsOf(scene, bob.userId)).toMatchObject({ users: 0, recipes: 0, uploads: 0 });
  });

  it('laisse fermé l’endpoint remove-user de Better Auth, même pour un admin', async () => {
    const bob = await openSession(scene, BOB);

    const res = await admin.request(
      '/api/auth/admin/remove-user',
      json('POST', { userId: bob.userId }),
    );

    expect(await problemOf(res)).toMatchObject({ status: 404, problemJson: true });
    expect(await sessionEmailOf(scene, bob.cookie)).toBe(BOB.email);
    expect(await rowsOf(scene, bob.userId)).toMatchObject({ users: 1, sessions: 1 });
  });
});
