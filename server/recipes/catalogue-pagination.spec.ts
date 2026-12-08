import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes.js';
import { UserIdSchema } from '../auth/auth-service.js';
import { createInMemoryStore } from '../store.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { buildTestApp } from '../testing/test-app.js';

const IdsSchema = z.array(z.looseObject({ id: z.string() }));
const NEXT_CURSOR = 'x-next-cursor';

async function catalogueOf(extra: number) {
  const store = createInMemoryStore();
  const author = UserIdSchema.parse('user-ana');
  for (let created = 0; created < extra; created += 1) {
    await store.create(aCreateRecipeInput({ title: `Recette ${String(created)}` }), author);
  }
  return { app: buildTestApp({ store }).app, total: INITIAL_RECIPES.length + extra };
}

const idsOf = async (res: Response) => IdsSchema.parse(await res.json()).map(({ id }) => id);

describe('GET /api/recipes — catalogue paginé', () => {
  it('borne la réponse à 100 recettes et annonce la suite dans X-Next-Cursor', async () => {
    const { app } = await catalogueOf(101);

    const res = await app.request('/api/recipes');

    expect(res.status).toBe(200);
    expect(await idsOf(res)).toHaveLength(100);
    expect(res.headers.get(NEXT_CURSOR)).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('sert tout le catalogue en suivant les curseurs, sans doublon ni manque', async () => {
    const { app, total } = await catalogueOf(7);
    const seen: string[] = [];
    let path: string | null = '/api/recipes?limit=5';

    while (path !== null) {
      const res: Response = await app.request(path);
      const ids = await idsOf(res);
      expect(ids.length).toBeLessThanOrEqual(5);
      seen.push(...ids);
      const next = res.headers.get(NEXT_CURSOR);
      path = next === null ? null : `/api/recipes?limit=5&cursor=${next}`;
    }

    expect(seen).toHaveLength(total);
    expect(new Set(seen).size).toBe(total);
  });

  it('n’annonce aucune suite quand tout le catalogue tient dans la page', async () => {
    const { app, total } = await catalogueOf(0);

    const res = await app.request('/api/recipes');

    expect(await idsOf(res)).toHaveLength(total);
    expect(res.headers.get(NEXT_CURSOR)).toBeNull();
  });

  it.each(['limit=0', 'limit=101', 'limit=abc', `cursor=${'a'.repeat(201)}`])(
    'refuse 400 un paramètre hors bornes (%s)',
    async (query) => {
      const { app } = await catalogueOf(0);

      const res = await app.request(`/api/recipes?${query}`);

      expect(res.status).toBe(400);
    },
  );

  it('refuse 400 un curseur qui ne désigne aucune position, en nommant le paramètre', async () => {
    const { app } = await catalogueOf(0);

    const res = await app.request('/api/recipes?cursor=pas-un-curseur');

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ status: 400, errors: [{ path: 'cursor' }] });
  });
});
