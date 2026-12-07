import { assert, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { UserIdSchema } from '../auth/auth-service.js';
import { createInMemoryRecipesAndGroups } from '../groups/in-memory-recipes-and-groups.js';
import type { RecipeStore } from '../store.js';
import { createGroup, jsonRequest, problemResponse, receivedProblem } from '../testing/groups.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { aTestUser, openSession, type TestSession } from '../testing/session.js';
import { buildTestApp } from '../testing/test-app.js';
import { RECIPES_PER_ACCOUNT } from './recipe-quota.js';

const IdSchema = z.object({ id: z.string() });

const create = (session: TestSession, title = 'Une recette de plus') =>
  session.request('/api/recipes', jsonRequest('POST', aCreateRecipeInput({ title })));

describe('Quota de recettes par compte', () => {
  let store: RecipeStore;
  let ana: TestSession;
  let bob: TestSession;
  let anaRecipes: readonly string[];

  beforeEach(async () => {
    const memory = createInMemoryRecipesAndGroups();
    store = memory.store;
    const testApp = buildTestApp({ store, groups: memory.groups });
    ana = await openSession(testApp);
    bob = await openSession(testApp, aTestUser({ name: 'Bob', email: 'bob@famille.example' }));
    const owner = UserIdSchema.parse(ana.userId);
    const seeded = [];
    for (let n = 0; n < RECIPES_PER_ACCOUNT - 1; n++) {
      seeded.push(await store.create(aCreateRecipeInput({ title: `Recette ${String(n)}` }), owner));
    }
    anaRecipes = seeded.map(({ id }) => id);
  });

  it('accepte la dernière recette du quota puis refuse 422 la suivante, sans rien créer', async () => {
    const last = await create(ana, 'La dernière permise');
    const refused = await create(ana, 'Une de trop');

    expect(last.status).toBe(201);
    expect(await receivedProblem(refused)).toMatchObject(
      problemResponse(422, 'RECIPE_QUOTA_REACHED'),
    );
    expect(await store.countOwnedBy(UserIdSchema.parse(ana.userId))).toBe(RECIPES_PER_ACCOUNT);
  });

  it('refuse 422 une copie vers un groupe quand le quota est atteint', async () => {
    await create(ana);
    const group = await createGroup(ana);
    const [source] = anaRecipes;
    assert(source, 'aucune recette à copier');

    const refused = await ana.request(
      `/api/recipes/${source}/copies`,
      jsonRequest('POST', { groupId: group }),
    );

    expect(await receivedProblem(refused)).toMatchObject(
      problemResponse(422, 'RECIPE_QUOTA_REACHED'),
    );
    expect(await store.countOwnedBy(UserIdSchema.parse(ana.userId))).toBe(RECIPES_PER_ACCOUNT);
  });

  it('ne compte pas les recettes des autres comptes', async () => {
    await create(ana);

    expect((await create(bob)).status).toBe(201);
  });

  it('rend une place quand une recette est supprimée', async () => {
    const last = await create(ana);
    const { id } = IdSchema.parse(await last.json());
    await ana.request(`/api/recipes/${id}`, { method: 'DELETE' });

    expect((await create(ana)).status).toBe(201);
  });
});
