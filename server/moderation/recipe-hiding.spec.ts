import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes.js';
import type { AdminScene } from '../testing/admin.js';
import { anAdminUser, openAdminSession } from '../testing/admin.js';
import { aCommentInput } from '../testing/comment-builder.js';
import { hideRecipe, moderationScene, recipeHiddenPath } from '../testing/moderation.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { aTestUser, browserRequest, openSession, type TestSession } from '../testing/session.js';

const FIRST_HIDING = Date.UTC(2026, 10, 12, 9, 30, 0);
const FIRST_HIDING_ISO = '2026-11-12T09:30:00.000Z';
const LATER = Date.UTC(2026, 10, 12, 18, 45, 0);

const BOB = aTestUser({ name: 'Bob', email: 'bob@famille.example' });
const DESSERTS = 'Desserts & Douceurs';
const DEMO_DESSERT_IDS = INITIAL_RECIPES.filter((recipe) => recipe.category === DESSERTS).map(
  (recipe) => recipe.id,
);
const DEMO_IDS = INITIAL_RECIPES.map((recipe) => recipe.id);

const jsonRequest = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const ViewSchema = z.looseObject({ id: z.string(), hiddenAt: z.unknown() });
const CreatedSchema = z.object({ id: z.string().min(1) });

const sorted = (ids: readonly string[]) => [...ids].sort((a, b) => a.localeCompare(b));

async function problemOf(res: Response) {
  const body: unknown = await res.json();
  return {
    status: res.status,
    problemJson: res.headers.get('content-type')?.includes('application/problem+json') ?? false,
    body,
  };
}

const aProblem = (status: number) => ({ status, problemJson: true, body: { status } });

describe('Masquer et rétablir une recette (admin)', () => {
  let now: number;
  let scene: AdminScene;
  let admin: TestSession;
  let ana: TestSession;
  let bob: TestSession;
  let hidden: string;
  let twin: string;

  type Reader = 'le visiteur' | 'Bob' | 'Ana' | 'l’admin';
  const readAs = (reader: Reader, path: string) => {
    switch (reader) {
      case 'le visiteur':
        return scene.app.request(path);
      case 'Bob':
        return bob.request(path);
      case 'Ana':
        return ana.request(path);
      case 'l’admin':
        return admin.request(path);
    }
  };

  const publish = async (title: string) => {
    const res = await ana.request(
      '/api/recipes',
      jsonRequest('POST', aCreateRecipeInput({ title, category: DESSERTS })),
    );
    assert(res.status === 201, `publication refusée (${String(res.status)})`);
    return CreatedSchema.parse(await res.json()).id;
  };

  const catalogueIdsOf = async (reader: Reader, query = '') => {
    const res = await readAs(reader, `/api/recipes${query}`);
    expect(res.status).toBe(200);
    return sorted(
      z
        .array(ViewSchema)
        .parse(await res.json())
        .map((recipe) => recipe.id),
    );
  };

  const restore = (session: TestSession, id: string) =>
    session.request(recipeHiddenPath(id), { method: 'DELETE' });

  const moderationEvents = () =>
    scene.securityLog.events.filter((event) => event.action.startsWith('admin-recipe-'));

  beforeEach(async () => {
    now = FIRST_HIDING;
    scene = await moderationScene({ now: () => now });
    admin = await openAdminSession(scene, anAdminUser());
    ana = await openSession(scene);
    bob = await openSession(scene, BOB);
    hidden = await publish('Clafoutis aux cerises');
    twin = await publish('Clafoutis aux poires');
  });

  afterEach(async () => {
    await scene.dispose();
  });

  it('masque une recette et la rend à l’admin avec sa date de masquage', async () => {
    const res = await admin.request(recipeHiddenPath(hidden), { method: 'PUT' });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      id: hidden,
      title: 'Clafoutis aux cerises',
      canEdit: false,
      hiddenAt: FIRST_HIDING_ISO,
    });
  });

  it('garde la date du premier masquage quand on masque de nouveau', async () => {
    await hideRecipe(admin, hidden);
    now = LATER;

    const res = await admin.request(recipeHiddenPath(hidden), { method: 'PUT' });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: hidden, hiddenAt: FIRST_HIDING_ISO });
  });

  it('rétablit une recette masquée, de nouveau visible du public', async () => {
    await hideRecipe(admin, hidden);

    const res = await restore(admin, hidden);

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: hidden, hiddenAt: null });
    expect((await readAs('le visiteur', `/api/recipes/${hidden}`)).status).toBe(200);
    expect(await catalogueIdsOf('le visiteur', '?q=clafoutis')).toEqual(sorted([hidden, twin]));
  });

  it('rétablit sans effet une recette visible', async () => {
    const res = await restore(admin, twin);

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: twin, hiddenAt: null });
  });

  it.each([
    ['le visiteur', '', [...DEMO_IDS]],
    ['le visiteur', '?q=clafoutis', []],
    ['le visiteur', `?category=${encodeURIComponent(DESSERTS)}`, [...DEMO_DESSERT_IDS]],
    ['Bob', '', [...DEMO_IDS]],
    ['Bob', '?q=clafoutis', []],
    ['Bob', `?category=${encodeURIComponent(DESSERTS)}`, [...DEMO_DESSERT_IDS]],
  ] as const)(
    'retire la recette masquée du catalogue (%s, filtre « %s »)',
    async (reader, query, demoIds) => {
      await hideRecipe(admin, hidden);

      expect(await catalogueIdsOf(reader, query)).toEqual(sorted([...demoIds, twin]));
    },
  );

  it.each([
    ['le visiteur', 'la fiche', ''],
    ['le visiteur', 'les commentaires', '/comments'],
    ['le visiteur', 'les votes', '/votes'],
    ['Bob', 'la fiche', ''],
    ['Bob', 'les commentaires', '/comments'],
    ['Bob', 'les votes', '/votes'],
  ] as const)('répond 404 sur la recette masquée (%s, %s)', async (reader, _read, suffix) => {
    await hideRecipe(admin, hidden);

    const res = await readAs(reader, `/api/recipes/${hidden}${suffix}`);

    expect(await problemOf(res)).toMatchObject(aProblem(404));
  });

  it.each(['Ana', 'l’admin'] as const)(
    'montre la recette masquée à %s, dans le catalogue et la fiche, avec sa date de masquage',
    async (reader) => {
      await hideRecipe(admin, hidden);

      const catalogue = await readAs(reader, '/api/recipes');
      const detail = await readAs(reader, `/api/recipes/${hidden}`);

      expect(z.array(ViewSchema).parse(await catalogue.json())).toContainEqual(
        expect.objectContaining({ id: hidden, hiddenAt: FIRST_HIDING_ISO }),
      );
      expect(detail.status).toBe(200);
      expect(await detail.json()).toMatchObject({ id: hidden, hiddenAt: FIRST_HIDING_ISO });
    },
  );

  it.each([
    ['Ana', 'les commentaires', '/comments'],
    ['Ana', 'les votes', '/votes'],
    ['l’admin', 'les commentaires', '/comments'],
    ['l’admin', 'les votes', '/votes'],
  ] as const)('ouvre à %s %s de la recette masquée', async (reader, _read, suffix) => {
    await hideRecipe(admin, hidden);

    const res = await readAs(reader, `/api/recipes/${hidden}${suffix}`);

    expect(res.status).toBe(200);
  });

  it.each([
    ['vote', 'PUT', '/vote', { value: -1 }],
    ['retire son vote', 'DELETE', '/vote', undefined],
    ['commente', 'POST', '/comments', aCommentInput()],
  ] as const)(
    'répond 404 à Bob qui %s sur la recette masquée, sans rien changer',
    async (_action, method, suffix, body) => {
      expect(
        (await bob.request(`/api/recipes/${hidden}/vote`, jsonRequest('PUT', { value: 1 }))).status,
      ).toBe(200);
      await hideRecipe(admin, hidden);

      const res = await bob.request(
        `/api/recipes/${hidden}${suffix}`,
        body === undefined ? { method } : jsonRequest(method, body),
      );

      expect(await problemOf(res)).toMatchObject(aProblem(404));
      expect((await restore(admin, hidden)).status).toBe(200);
      expect(await (await bob.request(`/api/recipes/${hidden}/votes`)).json()).toEqual({
        up: 1,
        down: 0,
        mine: 1,
        rating: { kind: 'new' },
      });
      expect(await (await bob.request(`/api/recipes/${hidden}/comments`)).json()).toEqual({
        items: [],
        nextCursor: null,
      });
    },
  );

  it('répond 404 à Bob qui met en favori la recette masquée, sans rien enregistrer', async () => {
    await hideRecipe(admin, hidden);

    const res = await bob.request(`/api/me/favorites/${hidden}`, { method: 'PUT' });

    expect(res.status).toBe(404);
    expect(await problemOf(res)).toMatchObject(aProblem(404));
    expect((await restore(admin, hidden)).status).toBe(200);
    expect(await (await bob.request('/api/me/favorites')).json()).toEqual({ recipeIds: [] });
  });

  it('retire la recette masquée de la liste et de la fusion des favoris de Bob, puis la rend après rétablissement', async () => {
    for (const id of [hidden, twin]) {
      expect((await bob.request(`/api/me/favorites/${id}`, { method: 'PUT' })).status).toBe(204);
    }
    await hideRecipe(admin, hidden);

    const listed = await bob.request('/api/me/favorites');
    const merged = await bob.request(
      '/api/me/favorites/merge',
      jsonRequest('POST', { recipeIds: [hidden] }),
    );

    expect(await listed.json()).toEqual({ recipeIds: [twin] });
    expect(await merged.json()).toEqual({ recipeIds: [twin] });
    expect((await restore(admin, hidden)).status).toBe(200);
    const { recipeIds } = z
      .object({ recipeIds: z.array(z.string()) })
      .parse(await (await bob.request('/api/me/favorites')).json());
    expect(sorted(recipeIds)).toEqual(sorted([hidden, twin]));
  });

  it('laisse Ana voter, commenter et mettre en favori sa recette masquée', async () => {
    await hideRecipe(admin, hidden);

    const vote = await ana.request(`/api/recipes/${hidden}/vote`, jsonRequest('PUT', { value: 1 }));
    const comment = await ana.request(
      `/api/recipes/${hidden}/comments`,
      jsonRequest('POST', aCommentInput()),
    );
    const favorite = await ana.request(`/api/me/favorites/${hidden}`, { method: 'PUT' });

    expect(vote.status).toBe(200);
    expect(await vote.json()).toEqual({ up: 1, down: 0, mine: 1, rating: { kind: 'new' } });
    expect(comment.status).toBe(201);
    expect(favorite.status).toBe(204);
    expect(await (await ana.request('/api/me/favorites')).json()).toEqual({ recipeIds: [hidden] });
  });

  it('montre à Ana sa recette masquée dans « Mes recettes », avec sa date de masquage', async () => {
    await hideRecipe(admin, hidden);

    const res = await ana.request('/api/me/recipes');

    expect(res.status).toBe(200);
    const { recipes } = z.object({ recipes: z.array(ViewSchema) }).parse(await res.json());
    expect(
      recipes
        .map(({ id, hiddenAt }) => ({ id, hiddenAt }))
        .sort((a, b) => a.id.localeCompare(b.id)),
    ).toEqual(
      [
        { id: hidden, hiddenAt: FIRST_HIDING_ISO },
        { id: twin, hiddenAt: null },
      ].sort((a, b) => a.id.localeCompare(b.id)),
    );
  });

  it('laisse l’autrice modifier et supprimer sa recette masquée, et répond 404 à Bob', async () => {
    await hideRecipe(admin, hidden);

    const bobUpdate = await bob.request(
      `/api/recipes/${hidden}`,
      jsonRequest('PUT', { title: 'Détournée' }),
    );
    const bobDelete = await bob.request(`/api/recipes/${hidden}`, { method: 'DELETE' });
    const anaUpdate = await ana.request(
      `/api/recipes/${hidden}`,
      jsonRequest('PUT', { title: 'Clafoutis revisité' }),
    );

    expect(await problemOf(bobUpdate)).toMatchObject(aProblem(404));
    expect(await problemOf(bobDelete)).toMatchObject(aProblem(404));
    expect(anaUpdate.status).toBe(200);
    expect(await anaUpdate.json()).toMatchObject({
      id: hidden,
      title: 'Clafoutis revisité',
      hiddenAt: FIRST_HIDING_ISO,
    });
    const anaDelete = await ana.request(`/api/recipes/${hidden}`, { method: 'DELETE' });
    expect(anaDelete.status).toBe(200);
    expect((await readAs('l’admin', `/api/recipes/${hidden}`)).status).toBe(404);
  });

  it.each([
    ['le catalogue', '/api/recipes'],
    ['la fiche', '/api/recipes/recette-1'],
  ])('ne laisse en cache aucune réponse (%s)', async (_read, path) => {
    const res = await readAs('le visiteur', path);

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it.each([
    { route: 'PUT', alreadyHidden: false, expectedHiddenAt: null },
    { route: 'DELETE', alreadyHidden: true, expectedHiddenAt: FIRST_HIDING_ISO },
  ] as const)(
    'refuse 401 sans session et 403 à l’autrice sur $route, sans rien changer',
    async ({ route, alreadyHidden, expectedHiddenAt }) => {
      if (alreadyHidden) await hideRecipe(admin, hidden);

      const anonymous = await scene.app.request(
        recipeHiddenPath(hidden),
        browserRequest({ method: route }),
      );
      const author = await ana.request(recipeHiddenPath(hidden), { method: route });

      expect(await problemOf(anonymous)).toMatchObject(aProblem(401));
      expect(await problemOf(author)).toMatchObject(aProblem(403));
      expect(await (await readAs('l’admin', `/api/recipes/${hidden}`)).json()).toMatchObject({
        id: hidden,
        hiddenAt: expectedHiddenAt,
      });
    },
  );

  it.each([
    ['PUT', 'admin-recipe-hide'],
    ['DELETE', 'admin-recipe-restore'],
  ] as const)(
    'répond 404 à %s sur une recette inconnue, refus journalisé',
    async (method, action) => {
      const res = await admin.request(recipeHiddenPath('recette-inconnue'), { method });

      expect(await problemOf(res)).toMatchObject(aProblem(404));
      expect(moderationEvents()).toEqual([
        {
          action,
          outcome: 'refused',
          actorId: admin.userId,
          contentId: 'recette-inconnue',
          at: FIRST_HIDING_ISO,
        },
      ]);
    },
  );

  it('journalise masquage et rétablissement avec acteur et identifiant, sans titre', async () => {
    await hideRecipe(admin, hidden);
    expect((await restore(admin, hidden)).status).toBe(200);

    expect(moderationEvents()).toEqual([
      {
        action: 'admin-recipe-hide',
        outcome: 'succeeded',
        actorId: admin.userId,
        contentId: hidden,
        at: FIRST_HIDING_ISO,
      },
      {
        action: 'admin-recipe-restore',
        outcome: 'succeeded',
        actorId: admin.userId,
        contentId: hidden,
        at: FIRST_HIDING_ISO,
      },
    ]);
  });

  it('journalise le refus d’un masquage demandé par un compte user', async () => {
    await ana.request(recipeHiddenPath(hidden), { method: 'PUT' });

    expect(moderationEvents()).toEqual([
      {
        action: 'admin-recipe-hide',
        outcome: 'refused',
        actorId: ana.userId,
        contentId: hidden,
        at: FIRST_HIDING_ISO,
      },
    ]);
  });
});
