import { eq } from 'drizzle-orm';
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes.js';
import { UploadTicketSchema } from '../../src/app/core/models/upload.model.js';
import { UserIdSchema } from '../auth/auth-service.js';
import * as schema from '../db/schema.js';
import { anAdminUser, openAdminSession, type AdminScene } from '../testing/admin.js';
import { aCommentInput } from '../testing/comment-builder.js';
import {
  adminCommentPath,
  adminRecipePath,
  hideComment,
  hideRecipe,
  moderationScene,
} from '../testing/moderation.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { aTestUser, browserRequest, openSession, type TestSession } from '../testing/session.js';
import { withPhotos } from '../testing/test-photos.js';
import { aCreateUploadInput, photoBytes } from '../testing/upload-builder.js';

const NOW = Date.UTC(2026, 10, 13, 10, 0, 0);
const NOW_ISO = '2026-11-13T10:00:00.000Z';
const UNSPLASH = 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=800';

const BOB = aTestUser({ name: 'Bob', email: 'bob@famille.example' });

const [demo] = INITIAL_RECIPES.map((recipe) => recipe.id);
assert(demo, 'au moins une recette de démonstration');

const jsonRequest = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const CreatedSchema = z.object({ id: z.string().min(1) });
const PageSchema = z.object({ items: z.array(z.looseObject({ id: z.string() })) });

const finalKeyOf = (ticket: { readonly id: string }) => `recipes/${ticket.id}.webp`;

async function problemOf(res: Response) {
  const body: unknown = await res.json();
  return {
    status: res.status,
    problemJson: res.headers.get('content-type')?.includes('application/problem+json') ?? false,
    body,
  };
}

const aProblem = (status: number) => ({ status, problemJson: true, body: { status } });

const NO_TRACE = { recipe: 0, favorites: 0, votes: 0, comments: 0 };
const ENGAGED_ONCE = { recipe: 1, favorites: 1, votes: 1, comments: 1 };

describe('Supprimer une recette ou un commentaire (admin)', () => {
  let scene: AdminScene;
  let photos: ReturnType<typeof withPhotos>;
  let admin: TestSession;
  let ana: TestSession;
  let bob: TestSession;

  const uploadPhoto = async (member: TestSession) => {
    const bytes = photoBytes('webp');
    const res = await member.request(
      '/api/uploads',
      jsonRequest('POST', aCreateUploadInput({ size: bytes.byteLength })),
    );
    assert(res.status === 201, `envoi refusé (${String(res.status)})`);
    const ticket = UploadTicketSchema.parse(await res.json());
    assert(photos.storage.receiveBrowserPut(ticket, bytes) === 'stored', 'photo non reçue');
    return ticket;
  };

  const publish = async (title: string, imageUrl: string = UNSPLASH) => {
    const res = await ana.request(
      '/api/recipes',
      jsonRequest('POST', aCreateRecipeInput({ title, imageUrl })),
    );
    assert(res.status === 201, `publication refusée (${String(res.status)})`);
    return CreatedSchema.parse(await res.json()).id;
  };

  const commentOn = async (session: TestSession, recipeId: string, body: string) => {
    const res = await session.request(
      `/api/recipes/${recipeId}/comments`,
      jsonRequest('POST', aCommentInput({ body })),
    );
    assert(res.status === 201, `commentaire refusé (${String(res.status)})`);
    return CreatedSchema.parse(await res.json()).id;
  };

  const engage = async (session: TestSession, recipeId: string) => {
    const vote = await session.request(
      `/api/recipes/${recipeId}/vote`,
      jsonRequest('PUT', { value: 1 }),
    );
    assert(vote.status === 200, `vote refusé (${String(vote.status)})`);
    const favorite = await session.request(`/api/me/favorites/${recipeId}`, { method: 'PUT' });
    assert(favorite.status === 204, `favori refusé (${String(favorite.status)})`);
    await commentOn(session, recipeId, 'Une belle réussite.');
  };

  const traceOf = async (recipeId: string) => {
    const { db } = scene;
    const [recipes, favorites, votes, comments] = await Promise.all([
      db
        .select({ id: schema.recipes.id })
        .from(schema.recipes)
        .where(eq(schema.recipes.id, recipeId)),
      db
        .select({ id: schema.favorites.userId })
        .from(schema.favorites)
        .where(eq(schema.favorites.recipeId, recipeId)),
      db
        .select({ id: schema.recipeVotes.userId })
        .from(schema.recipeVotes)
        .where(eq(schema.recipeVotes.recipeId, recipeId)),
      db
        .select({ id: schema.recipeComments.id })
        .from(schema.recipeComments)
        .where(eq(schema.recipeComments.recipeId, recipeId)),
    ]);
    return {
      recipe: recipes.length,
      favorites: favorites.length,
      votes: votes.length,
      comments: comments.length,
    };
  };

  const commentIdsSeenByAdmin = async (recipeId: string) => {
    const res = await admin.request(`/api/recipes/${recipeId}/comments`);
    expect(res.status).toBe(200);
    return PageSchema.parse(await res.json()).items.map((item) => item.id);
  };

  const ticketsOf = (member: TestSession) =>
    photos.uploads.listOwnedBy(UserIdSchema.parse(member.userId));

  const removeRecipeAsAdmin = (id: string) =>
    admin.request(adminRecipePath(id), { method: 'DELETE' });

  const removalEvents = () =>
    scene.securityLog.events.filter((event) => event.action.endsWith('-delete'));

  beforeEach(async () => {
    const clock = { now: () => NOW };
    photos = withPhotos({ clock });
    scene = await moderationScene(clock, { photos: photos.photos });
    admin = await openAdminSession(scene, anAdminUser());
    ana = await openSession(scene);
    bob = await openSession(scene, BOB);
  });

  afterEach(async () => {
    await scene.dispose();
  });

  it('supprime la recette d’un membre avec sa photo hébergée, ses favoris, ses votes et ses commentaires', async () => {
    const doomedPhoto = await uploadPhoto(ana);
    const doomed = await publish('Clafoutis aux cerises', doomedPhoto.publicUrl);
    const keptPhoto = await uploadPhoto(ana);
    const kept = await publish('Clafoutis aux poires', keptPhoto.publicUrl);
    await engage(bob, doomed);
    await engage(bob, kept);

    const res = await removeRecipeAsAdmin(doomed);

    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
    expect(await traceOf(doomed)).toEqual(NO_TRACE);
    expect(await traceOf(kept)).toEqual(ENGAGED_ONCE);
    expect(photos.storage.keys).toEqual([finalKeyOf(keptPhoto)]);
    const keptTicket: unknown = expect.objectContaining({ id: keptPhoto.id, status: 'attached' });
    expect(await ticketsOf(ana)).toEqual([keptTicket]);
    expect(await problemOf(await admin.request(`/api/recipes/${doomed}`))).toMatchObject(
      aProblem(404),
    );
  });

  it('supprime une recette de démonstration sans toucher au stockage', async () => {
    const anasPhoto = await uploadPhoto(ana);
    await publish('Clafoutis aux cerises', anasPhoto.publicUrl);
    await engage(bob, demo);
    const before = photos.storage.operations.length;

    const res = await removeRecipeAsAdmin(demo);

    expect(res.status).toBe(204);
    expect(await traceOf(demo)).toEqual(NO_TRACE);
    expect(photos.storage.operations.slice(before)).toEqual([]);
    expect(photos.storage.keys).toEqual([finalKeyOf(anasPhoto)]);
  });

  it('supprime une recette masquée, avec sa photo hébergée', async () => {
    const photo = await uploadPhoto(ana);
    const hidden = await publish('Clafoutis aux cerises', photo.publicUrl);
    await engage(bob, hidden);
    await hideRecipe(admin, hidden);

    const res = await removeRecipeAsAdmin(hidden);

    expect(res.status).toBe(204);
    expect(await traceOf(hidden)).toEqual(NO_TRACE);
    expect(photos.storage.keys).toEqual([]);
    expect(await ticketsOf(ana)).toEqual([]);
  });

  it.each(['sous la recette d’Ana', 'sous une recette de démonstration', 'masqué'] as const)(
    'supprime un commentaire de Bob %s, sans toucher aux autres',
    async (cas) => {
      const recipe = cas === 'sous une recette de démonstration' ? demo : await publish('Gratin');
      const target = await commentOn(bob, recipe, 'Bob : trop salé.');
      const sibling = await commentOn(ana, recipe, 'Ana : merci !');
      if (cas === 'masqué') await hideComment(admin, target);

      const res = await admin.request(adminCommentPath(target), { method: 'DELETE' });

      expect(res.status).toBe(204);
      expect(await res.text()).toBe('');
      expect(await commentIdsSeenByAdmin(recipe)).toEqual([sibling]);
    },
  );

  it('laisse inchangée la suppression par l’autrice, photo comprise', async () => {
    const photo = await uploadPhoto(ana);
    const id = await publish('Clafoutis aux cerises', photo.publicUrl);
    await engage(bob, id);

    const res = await ana.request(`/api/recipes/${id}`, { method: 'DELETE' });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ id });
    expect(await traceOf(id)).toEqual(NO_TRACE);
    expect(photos.storage.keys).toEqual([]);
    expect(await ticketsOf(ana)).toEqual([]);
  });

  it('refuse à l’admin la route d’auteur sur la recette d’un membre, sans rien supprimer', async () => {
    const photo = await uploadPhoto(ana);
    const id = await publish('Clafoutis aux cerises', photo.publicUrl);

    const res = await admin.request(`/api/recipes/${id}`, { method: 'DELETE' });

    expect(await problemOf(res)).toMatchObject(aProblem(403));
    expect((await traceOf(id)).recipe).toBe(1);
    expect(photos.storage.keys).toEqual([finalKeyOf(photo)]);
  });

  it.each([
    { route: 'la recette', action: 'admin-recipe-delete' },
    { route: 'le commentaire', action: 'admin-comment-delete' },
  ] as const)(
    'refuse 401 sans session et 403 à son auteur sur la suppression de $route, sans rien supprimer, refus journalisés',
    async ({ route, action }) => {
      const recipe = await publish('Clafoutis aux cerises');
      const comment = await commentOn(bob, recipe, 'Bob : trop sucré.');
      const [path, author] =
        route === 'la recette' ? [adminRecipePath(recipe), ana] : [adminCommentPath(comment), bob];
      const contentId = route === 'la recette' ? recipe : comment;

      const anonymous = await scene.app.request(path, browserRequest({ method: 'DELETE' }));
      const byAuthor = await author.request(path, { method: 'DELETE' });

      expect(await problemOf(anonymous)).toMatchObject(aProblem(401));
      expect(await problemOf(byAuthor)).toMatchObject(aProblem(403));
      expect(await traceOf(recipe)).toEqual({ recipe: 1, favorites: 0, votes: 0, comments: 1 });
      expect(removalEvents()).toEqual([
        { action, outcome: 'refused', contentId, at: NOW_ISO },
        { action, outcome: 'refused', actorId: author.userId, contentId, at: NOW_ISO },
      ]);
    },
  );

  it.each([
    { route: 'une recette', path: adminRecipePath('inconnu'), action: 'admin-recipe-delete' },
    { route: 'un commentaire', path: adminCommentPath('inconnu'), action: 'admin-comment-delete' },
  ] as const)('répond 404 pour $route inconnu, refus journalisé', async ({ path, action }) => {
    const res = await admin.request(path, { method: 'DELETE' });

    expect(await problemOf(res)).toMatchObject(aProblem(404));
    expect(removalEvents()).toEqual([
      { action, outcome: 'refused', actorId: admin.userId, contentId: 'inconnu', at: NOW_ISO },
    ]);
  });

  it('journalise chaque suppression avec acteur et identifiant, sans titre ni texte', async () => {
    const recipe = await publish('Clafoutis aux cerises');
    const comment = await commentOn(bob, demo, 'Bob : trop sucré.');

    expect((await removeRecipeAsAdmin(recipe)).status).toBe(204);
    expect((await admin.request(adminCommentPath(comment), { method: 'DELETE' })).status).toBe(204);

    expect(removalEvents()).toEqual([
      {
        action: 'admin-recipe-delete',
        outcome: 'succeeded',
        actorId: admin.userId,
        contentId: recipe,
        at: NOW_ISO,
      },
      {
        action: 'admin-comment-delete',
        outcome: 'succeeded',
        actorId: admin.userId,
        contentId: comment,
        at: NOW_ISO,
      },
    ]);
  });
});
