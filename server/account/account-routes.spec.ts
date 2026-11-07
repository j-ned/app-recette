import { assert, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { RecipeSchema } from '../../src/app/core/models/recipe.model.js';
import { UserIdSchema } from '../auth/auth-service.js';
import { createInMemoryStore } from '../store.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { aTestUser, openSession, type TestSession } from '../testing/session.js';
import { buildTestApp } from '../testing/test-app.js';

const MY_RECIPES = '/api/me/recipes';

// Strict jusqu'à la recette : un champ réservé au serveur qui fuirait fait échouer la lecture.
const MyRecipesBodySchema = z.strictObject({
  recipes: z.array(z.strictObject(RecipeSchema.shape)),
  hasMore: z.boolean(),
});

const jsonRequest = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

async function publish(session: TestSession, title: string): Promise<void> {
  const res = await session.request(
    '/api/recipes',
    jsonRequest('POST', aCreateRecipeInput({ title })),
  );
  assert(res.status === 201, `création refusée (${String(res.status)})`);
}

async function myRecipesOf(session: TestSession) {
  const res = await session.request(MY_RECIPES);
  expect(res.status).toBe(200);
  return MyRecipesBodySchema.parse(await res.json());
}

async function buildAppWithTwoUsers() {
  const store = createInMemoryStore();
  const testApp = buildTestApp({ store });
  const ana = await openSession(testApp);
  const bob = await openSession(testApp, aTestUser({ name: 'Bob', email: 'bob@famille.example' }));
  return { app: testApp.app, store, ana, bob };
}

describe('GET /api/me/recipes — mes recettes', () => {
  it('refuse 401 problem+json sans session', async () => {
    const { app } = buildTestApp();

    const res = await app.request(MY_RECIPES);

    expect(res.status).toBe(401);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(await res.json()).toMatchObject({ status: 401, title: 'Authentification requise' });
  });

  it('renvoie les recettes publiées par le compte, la plus récente d’abord, éditables', async () => {
    const { ana } = await buildAppWithTwoUsers();
    await publish(ana, 'Tarte aux pommes');
    await publish(ana, 'Soupe au pistou');

    const { recipes, hasMore } = await myRecipesOf(ana);

    expect(recipes.map((recipe) => recipe.title)).toEqual(['Soupe au pistou', 'Tarte aux pommes']);
    expect(recipes.map((recipe) => recipe.canEdit)).toEqual([true, true]);
    expect(hasMore).toBe(false);
  });

  it('n’expose ni l’auteur ni son email dans la réponse', async () => {
    const { ana } = await buildAppWithTwoUsers();
    await publish(ana, 'Tarte aux pommes');

    const res = await ana.request(MY_RECIPES);

    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain(ana.userId);
    expect(text).not.toContain(ana.email);
    const body: unknown = JSON.parse(text);
    expect(body).toMatchObject({ recipes: [{ title: 'Tarte aux pommes' }] });
    expect(body).not.toHaveProperty('recipes.0.ownerId');
  });

  it('ne montre à Bob ni les recettes d’Ana ni les recettes de démonstration', async () => {
    const { ana, bob } = await buildAppWithTwoUsers();
    await publish(ana, 'Tarte aux pommes');

    expect(await myRecipesOf(bob)).toEqual({ recipes: [], hasMore: false });
  });

  it.each([
    { count: 100, hasMore: false },
    { count: 101, hasMore: true },
  ])(
    'borne la liste aux 100 plus récentes et signale hasMore $hasMore pour $count recettes',
    async ({ count, hasMore }) => {
      const { store, ana } = await buildAppWithTwoUsers();
      const owner = UserIdSchema.parse(ana.userId);
      // Une seconde d'écart par recette : l'ordre « plus récente d'abord » ne dépend pas de l'horloge réelle.
      const start = Date.now();
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        for (let i = 1; i <= count; i++) {
          vi.setSystemTime(start + i * 1000);
          await store.create(aCreateRecipeInput({ title: `Recette ${String(i)}` }), owner);
        }
      } finally {
        vi.useRealTimers();
      }

      const body = await myRecipesOf(ana);

      expect(body.hasMore).toBe(hasMore);
      expect(body.recipes.map((recipe) => recipe.title)).toEqual(
        Array.from({ length: 100 }, (_, i) => `Recette ${String(count - i)}`),
      );
    },
  );
});
