import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes.js';
import { anAdminUser, openAdminSession, type AdminScene } from '../testing/admin.js';
import { aCommentInput } from '../testing/comment-builder.js';
import { commentHiddenPath, hideComment, moderationScene } from '../testing/moderation.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { aTestUser, browserRequest, openSession, type TestSession } from '../testing/session.js';

const BOB_POSTED = Date.UTC(2026, 10, 12, 8, 0, 0);
const BOB_POSTED_ISO = '2026-11-12T08:00:00.000Z';
const ANA_POSTED = Date.UTC(2026, 10, 12, 8, 1, 0);
const HIDING = Date.UTC(2026, 10, 12, 9, 30, 0);
const HIDING_ISO = '2026-11-12T09:30:00.000Z';
const LATER = Date.UTC(2026, 10, 12, 18, 45, 0);

const BOB = aTestUser({ name: 'Bob', email: 'bob@famille.example' });
const CLEO = aTestUser({ name: 'Cléo', email: 'cleo@famille.example' });

const [demo] = INITIAL_RECIPES.map((recipe) => recipe.id);
assert(demo, 'au moins une recette de démonstration');

const jsonRequest = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const CreatedSchema = z.object({ id: z.string().min(1) });
const ItemSchema = z.looseObject({
  id: z.string(),
  hiddenAt: z.unknown(),
  canEdit: z.unknown(),
  canDelete: z.unknown(),
});
const PageSchema = z.object({ items: z.array(ItemSchema), nextCursor: z.string().nullable() });

async function problemOf(res: Response) {
  const body: unknown = await res.json();
  return {
    status: res.status,
    problemJson: res.headers.get('content-type')?.includes('application/problem+json') ?? false,
    body,
  };
}

const aProblem = (status: number) => ({ status, problemJson: true, body: { status } });

describe('Masquer et rétablir un commentaire (admin)', () => {
  let now: number;
  let scene: AdminScene;
  let admin: TestSession;
  let ana: TestSession;
  let bob: TestSession;
  let cleo: TestSession;
  let recipe: string;
  let bobs: string;
  let anas: string;

  type Reader = 'le visiteur' | 'Ana' | 'Bob' | 'Cléo' | 'l’admin';
  const readAs = (reader: Reader, path: string) => {
    switch (reader) {
      case 'le visiteur':
        return scene.app.request(path);
      case 'Ana':
        return ana.request(path);
      case 'Bob':
        return bob.request(path);
      case 'Cléo':
        return cleo.request(path);
      case 'l’admin':
        return admin.request(path);
    }
  };

  const commentOn = async (session: TestSession, recipeId: string, body: string) => {
    const res = await session.request(
      `/api/recipes/${recipeId}/comments`,
      jsonRequest('POST', aCommentInput({ body })),
    );
    assert(res.status === 201, `commentaire refusé (${String(res.status)})`);
    return CreatedSchema.parse(await res.json()).id;
  };

  const pageOf = async (reader: Reader, recipeId: string = recipe) => {
    const res = await readAs(reader, `/api/recipes/${recipeId}/comments`);
    expect(res.status).toBe(200);
    return PageSchema.parse(await res.json()).items;
  };

  const idsOf = async (reader: Reader, recipeId: string = recipe) =>
    (await pageOf(reader, recipeId)).map((item) => item.id);

  const restore = (session: TestSession, id: string) =>
    session.request(commentHiddenPath(id), { method: 'DELETE' });

  const moderationEvents = () =>
    scene.securityLog.events.filter((event) => event.action.startsWith('admin-comment-'));

  beforeEach(async () => {
    now = BOB_POSTED;
    scene = await moderationScene({ now: () => now });
    admin = await openAdminSession(scene, anAdminUser());
    ana = await openSession(scene);
    bob = await openSession(scene, BOB);
    cleo = await openSession(scene, CLEO);
    const published = await ana.request(
      '/api/recipes',
      jsonRequest('POST', aCreateRecipeInput({ title: 'Clafoutis aux cerises' })),
    );
    assert(published.status === 201, `publication refusée (${String(published.status)})`);
    recipe = CreatedSchema.parse(await published.json()).id;
    bobs = await commentOn(bob, recipe, 'Bob : un peu trop sucré à mon goût.');
    now = ANA_POSTED;
    anas = await commentOn(ana, recipe, 'Ana : merci pour vos retours !');
    now = HIDING;
  });

  afterEach(async () => {
    await scene.dispose();
  });

  it('masque un commentaire sous une recette de démonstration et le rend à l’admin avec sa date', async () => {
    now = BOB_POSTED;
    const onDemo = await commentOn(bob, demo, 'Bob sur la démonstration');
    now = HIDING;

    const res = await admin.request(commentHiddenPath(onDemo), { method: 'PUT' });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: onDemo,
      kind: 'avis',
      body: 'Bob sur la démonstration',
      authorName: 'Bob',
      createdAt: BOB_POSTED_ISO,
      editedAt: null,
      canEdit: false,
      canDelete: false,
      hiddenAt: HIDING_ISO,
    });
    expect(await idsOf('le visiteur', demo)).toEqual([]);
  });

  it('garde la date du premier masquage quand on masque de nouveau', async () => {
    await hideComment(admin, bobs);
    now = LATER;

    const res = await admin.request(commentHiddenPath(bobs), { method: 'PUT' });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: bobs, hiddenAt: HIDING_ISO });
  });

  it.each(['le visiteur', 'Ana', 'Cléo'] as const)(
    'retire le commentaire masqué de la page lue par %s',
    async (reader) => {
      await hideComment(admin, bobs);

      expect(await idsOf(reader)).toEqual([anas]);
    },
  );

  it.each([
    ['Bob', { canEdit: true, canDelete: true }],
    ['l’admin', { canEdit: false, canDelete: false }],
  ] as const)(
    'montre le commentaire masqué à %s, à sa place, avec sa date de masquage',
    async (reader, rights) => {
      await hideComment(admin, bobs);

      const items = await pageOf(reader);

      expect(
        items.map(({ id, hiddenAt, canEdit, canDelete }) => ({ id, hiddenAt, canEdit, canDelete })),
      ).toEqual([
        { id: anas, hiddenAt: null, canEdit: false, canDelete: false },
        { id: bobs, hiddenAt: HIDING_ISO, ...rights },
      ]);
    },
  );

  it('laisse Bob modifier puis supprimer son commentaire masqué, qui reste masqué', async () => {
    await hideComment(admin, bobs);

    const edited = await bob.request(
      `/api/comments/${bobs}`,
      jsonRequest('PATCH', { body: 'Bob : finalement, parfait.' }),
    );

    expect(edited.status).toBe(200);
    expect(await edited.json()).toMatchObject({
      id: bobs,
      body: 'Bob : finalement, parfait.',
      editedAt: HIDING_ISO,
      hiddenAt: HIDING_ISO,
    });
    expect(await idsOf('le visiteur')).toEqual([anas]);

    const removed = await bob.request(`/api/comments/${bobs}`, { method: 'DELETE' });

    expect(removed.status).toBe(204);
    expect(await idsOf('l’admin')).toEqual([anas]);
  });

  it.each([
    ['supprime', 'DELETE', undefined],
    ['modifie', 'PATCH', { body: 'Réécrit par Ana' }],
  ] as const)(
    'répond 404 à Ana qui %s le commentaire masqué de Bob sous sa recette, sans rien changer',
    async (_action, method, body) => {
      await hideComment(admin, bobs);

      const res = await ana.request(
        `/api/comments/${bobs}`,
        body === undefined ? { method } : jsonRequest(method, body),
      );

      expect(await problemOf(res)).toMatchObject(aProblem(404));
      expect((await pageOf('l’admin')).find((item) => item.id === bobs)).toMatchObject({
        id: bobs,
        hiddenAt: HIDING_ISO,
      });
    },
  );

  it('rétablit un commentaire, de nouveau visible de tous et supprimable par Ana', async () => {
    await hideComment(admin, bobs);

    const res = await restore(admin, bobs);

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: bobs, hiddenAt: null });
    expect(await idsOf('le visiteur')).toEqual([anas, bobs]);
    expect(await idsOf('Cléo')).toEqual([anas, bobs]);
    expect((await ana.request(`/api/comments/${bobs}`, { method: 'DELETE' })).status).toBe(204);
  });

  it('rétablit sans effet un commentaire visible', async () => {
    const res = await restore(admin, anas);

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: anas, hiddenAt: null });
  });

  it.each([
    { route: 'PUT', alreadyHidden: false, expectedHiddenAt: null },
    { route: 'DELETE', alreadyHidden: true, expectedHiddenAt: HIDING_ISO },
  ] as const)(
    'refuse 401 sans session et 403 à Bob, auteur du commentaire, sur $route, sans rien changer',
    async ({ route, alreadyHidden, expectedHiddenAt }) => {
      if (alreadyHidden) await hideComment(admin, bobs);

      const anonymous = await scene.app.request(
        commentHiddenPath(bobs),
        browserRequest({ method: route }),
      );
      const author = await bob.request(commentHiddenPath(bobs), { method: route });

      expect(await problemOf(anonymous)).toMatchObject(aProblem(401));
      expect(await problemOf(author)).toMatchObject(aProblem(403));
      expect((await pageOf('l’admin')).find((item) => item.id === bobs)).toMatchObject({
        id: bobs,
        hiddenAt: expectedHiddenAt,
      });
    },
  );

  it.each([
    ['PUT', 'admin-comment-hide'],
    ['DELETE', 'admin-comment-restore'],
  ] as const)(
    'répond 404 à %s sur un commentaire inconnu, refus journalisé',
    async (method, action) => {
      const res = await admin.request(commentHiddenPath('commentaire-inconnu'), { method });

      expect(await problemOf(res)).toMatchObject(aProblem(404));
      expect(moderationEvents()).toEqual([
        {
          action,
          outcome: 'refused',
          actorId: admin.userId,
          contentId: 'commentaire-inconnu',
          at: HIDING_ISO,
        },
      ]);
    },
  );

  it('journalise masquage et rétablissement d’un commentaire avec acteur et identifiant, sans son texte', async () => {
    await hideComment(admin, bobs);
    expect((await restore(admin, bobs)).status).toBe(200);

    expect(moderationEvents()).toEqual([
      {
        action: 'admin-comment-hide',
        outcome: 'succeeded',
        actorId: admin.userId,
        contentId: bobs,
        at: HIDING_ISO,
      },
      {
        action: 'admin-comment-restore',
        outcome: 'succeeded',
        actorId: admin.userId,
        contentId: bobs,
        at: HIDING_ISO,
      },
    ]);
  });

  it('journalise le refus d’un masquage demandé par un compte user', async () => {
    await bob.request(commentHiddenPath(bobs), { method: 'PUT' });

    expect(moderationEvents()).toEqual([
      {
        action: 'admin-comment-hide',
        outcome: 'refused',
        actorId: bob.userId,
        contentId: bobs,
        at: HIDING_ISO,
      },
    ]);
  });
});
