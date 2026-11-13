import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes.js';
import type { Clock } from '../rate-limit.js';
import { anAdminUser, openAdminSession, type AdminScene } from '../testing/admin.js';
import { aCommentInput } from '../testing/comment-builder.js';
import {
  commentHiddenPath,
  hideComment,
  hideRecipe,
  moderationScene,
  recipeHiddenPath,
} from '../testing/moderation.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { aTestUser, browserRequest, openSession, type TestSession } from '../testing/session.js';

const T0 = Date.UTC(2026, 10, 13, 9, 0, 0);
const MINUTE_MS = 60_000;
const HIDDEN = '/api/admin/hidden';

const BOB = aTestUser({ name: 'Bob', email: 'bob@famille.example' });

const [commentedDemo, hiddenDemo] = INITIAL_RECIPES;
assert(commentedDemo && hiddenDemo, 'deux recettes de démonstration attendues');

const jsonRequest = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

const CreatedSchema = z.object({ id: z.string().min(1) });

const PageBodySchema = z.object({
  items: z.array(z.looseObject({ kind: z.string(), id: z.string() })),
  total: z.number(),
  page: z.number(),
  pageSize: z.number(),
});

async function problemOf(res: Response) {
  const body: unknown = await res.json();
  return {
    status: res.status,
    problemJson: res.headers.get('content-type')?.includes('application/problem+json') ?? false,
    body,
  };
}

const aProblem = (status: number) => ({ status, problemJson: true, body: { status } });

describe('GET /api/admin/hidden — liste des contenus masqués', () => {
  let now: number;
  let scene: AdminScene;
  let admin: TestSession;
  let ana: TestSession;
  let bob: TestSession;

  const clock: Clock = { now: () => now };
  /** Chaque écriture à sa minute : dates de masquage distinctes, budgets de débit renouvelés. */
  const nextMinute = () => {
    now += MINUTE_MS;
    return new Date(now).toISOString();
  };

  const publish = async (title: string) => {
    nextMinute();
    const res = await ana.request(
      '/api/recipes',
      jsonRequest('POST', aCreateRecipeInput({ title })),
    );
    assert(res.status === 201, `publication refusée (${String(res.status)})`);
    return CreatedSchema.parse(await res.json()).id;
  };

  const commentOn = async (recipeId: string, body: string) => {
    nextMinute();
    const res = await bob.request(
      `/api/recipes/${recipeId}/comments`,
      jsonRequest('POST', aCommentInput({ body })),
    );
    assert(res.status === 201, `commentaire refusé (${String(res.status)})`);
    return CreatedSchema.parse(await res.json()).id;
  };

  const hideRecipeNow = async (id: string) => {
    const hiddenAt = nextMinute();
    await hideRecipe(admin, id);
    return hiddenAt;
  };

  const hideCommentNow = async (id: string) => {
    const hiddenAt = nextMinute();
    await hideComment(admin, id);
    return hiddenAt;
  };

  const pageOf = async (query = '') => {
    nextMinute();
    const res = await admin.request(`${HIDDEN}${query}`);
    expect(res.status).toBe(200);
    return PageBodySchema.parse(await res.json());
  };

  beforeEach(async () => {
    now = T0;
    scene = await moderationScene(clock);
    admin = await openAdminSession(scene, anAdminUser());
    ana = await openSession(scene, aTestUser({ name: 'Ana', email: 'ana@famille.example' }));
    bob = await openSession(scene, BOB);
  });

  afterEach(async () => {
    await scene.dispose();
  });

  it('liste recettes et commentaires masqués, 20 par page, du plus récent au plus ancien, sans trou ni doublon', async () => {
    const anaRecipe = await publish('Soupe d’Ana');
    const commentIds: string[] = [];
    for (let index = 1; index <= 21; index += 1) {
      commentIds.push(await commentOn(commentedDemo.id, `Avis numéro ${String(index)}`));
    }
    const hiddenNewestFirst: string[] = [];
    const hideInOrder = async (kind: 'recipe' | 'comment', id: string) => {
      await (kind === 'recipe' ? hideRecipeNow(id) : hideCommentNow(id));
      hiddenNewestFirst.unshift(`${kind}:${id}`);
    };
    for (const id of commentIds.slice(0, 10)) await hideInOrder('comment', id);
    await hideInOrder('recipe', hiddenDemo.id);
    for (const id of commentIds.slice(10, 20)) await hideInOrder('comment', id);
    await hideInOrder('recipe', anaRecipe);
    for (const id of commentIds.slice(20)) await hideInOrder('comment', id);
    const keysOf = (page: z.infer<typeof PageBodySchema>) =>
      page.items.map((item) => `${item.kind}:${item.id}`);

    const first = await pageOf();
    const second = await pageOf('?page=2');

    expect(keysOf(first)).toEqual(hiddenNewestFirst.slice(0, 20));
    expect(keysOf(second)).toEqual(hiddenNewestFirst.slice(20));
    expect({ ...first, items: first.items.length }).toEqual({
      items: 20,
      total: 23,
      page: 1,
      pageSize: 20,
    });
    expect({ ...second, items: second.items.length }).toEqual({
      items: 3,
      total: 23,
      page: 2,
      pageSize: 20,
    });
  });

  it('rend type, titre ou extrait, nom de l’auteur et date de masquage, sans le texte complet', async () => {
    const anaRecipe = await publish('Soupe d’Ana');
    const bobComment = await commentOn(anaRecipe, 'Miam'.repeat(40));
    const demoHiddenAt = await hideRecipeNow(hiddenDemo.id);
    const recipeHiddenAt = await hideRecipeNow(anaRecipe);
    const commentHiddenAt = await hideCommentNow(bobComment);

    expect(await pageOf()).toEqual({
      items: [
        {
          kind: 'comment',
          id: bobComment,
          recipeId: anaRecipe,
          excerpt: `${'Miam'.repeat(30)}…`,
          authorName: 'Bob',
          hiddenAt: commentHiddenAt,
        },
        {
          kind: 'recipe',
          id: anaRecipe,
          title: 'Soupe d’Ana',
          authorName: 'Ana',
          hiddenAt: recipeHiddenAt,
        },
        {
          kind: 'recipe',
          id: hiddenDemo.id,
          title: hiddenDemo.title,
          authorName: null,
          hiddenAt: demoHiddenAt,
        },
      ],
      total: 3,
      page: 1,
      pageSize: 20,
    });
  });

  it('place la recette avant le commentaire masqués au même instant', async () => {
    const bobComment = await commentOn(commentedDemo.id, 'Trop sucré.');
    nextMinute();
    await hideComment(admin, bobComment);
    await hideRecipe(admin, hiddenDemo.id);

    const page = await pageOf();

    expect(page.items.map((item) => `${item.kind}:${item.id}`)).toEqual([
      `recipe:${hiddenDemo.id}`,
      `comment:${bobComment}`,
    ]);
  });

  it('ne liste plus les contenus rétablis', async () => {
    const bobComment = await commentOn(commentedDemo.id, 'Trop sucré.');
    await hideRecipeNow(hiddenDemo.id);
    await hideCommentNow(bobComment);
    nextMinute();
    for (const path of [recipeHiddenPath(hiddenDemo.id), commentHiddenPath(bobComment)]) {
      const res = await admin.request(path, { method: 'DELETE' });
      assert(res.status === 200, `rétablissement refusé (${String(res.status)})`);
    }

    expect(await pageOf()).toEqual({ items: [], total: 0, page: 1, pageSize: 20 });
  });

  it('rend une page vide au-delà du total, jusqu’à la page 50', async () => {
    await hideRecipeNow(hiddenDemo.id);

    expect(await pageOf('?page=50')).toEqual({ items: [], total: 1, page: 50, pageSize: 20 });
  });

  it.each([
    ['une page nulle', '?page=0'],
    ['une page négative', '?page=-1'],
    ['une page décimale', '?page=1.5'],
    ['une page non numérique', '?page=deux'],
    ['une page au-delà de 50', '?page=51'],
  ])('refuse 400 %s', async (_label, query) => {
    const res = await admin.request(`${HIDDEN}${query}`);

    expect(await problemOf(res)).toMatchObject(aProblem(400));
  });

  it('ne laisse aucune réponse en cache', async () => {
    const res = await admin.request(HIDDEN);

    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('refuse 401 sans session et 403 à un compte user, avant de valider la page', async () => {
    const anonymous = await scene.app.request(`${HIDDEN}?page=0`, browserRequest());
    const member = await ana.request(`${HIDDEN}?page=0`);

    expect(await problemOf(anonymous)).toMatchObject(aProblem(401));
    expect(await problemOf(member)).toMatchObject(aProblem(403));
  });

  it('journalise la consultation et le refus d’un compte user, sans contenu', async () => {
    const at = new Date(now).toISOString();
    const start = scene.securityLog.events.length;

    await admin.request(HIDDEN);
    await ana.request(HIDDEN);

    expect(scene.securityLog.events.slice(start)).toEqual([
      { action: 'admin-hidden-list', outcome: 'succeeded', actorId: admin.userId, at },
      { action: 'admin-hidden-list', outcome: 'refused', actorId: ana.userId, at },
    ]);
  });
});
