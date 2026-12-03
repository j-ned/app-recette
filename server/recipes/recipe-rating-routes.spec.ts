import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes.js';
import { UserIdSchema } from '../auth/auth-service.js';
import { createDrizzleVoteStore } from '../db/drizzle-vote-store.js';
import { users } from '../db/schema.js';
import { GroupIdSchema } from '../groups/group-store.js';
import type { Clock } from '../rate-limit.js';
import { aCreateGroupInput } from '../testing/group-builder.js';
import {
  createGroup,
  groupRecipesPath,
  groupRecipesScene,
  type GroupRecipesScene,
  jsonRequest,
} from '../testing/groups.js';
import { unrestrictedScope } from '../testing/read-scopes.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { openSession, type TestSession } from '../testing/session.js';

const T0 = Date.UTC(2026, 11, 1, 9, 0, 0);
const clock: Clock = { now: () => T0 };

const [first, second, third] = INITIAL_RECIPES.map((recipe) => recipe.id);
assert(first && second && third, 'au moins trois recettes de démonstration');

const VOTERS = Array.from({ length: 6 }, (_, index) =>
  UserIdSchema.parse(`user-votant-${String(index + 1)}`),
);

const NEW = { kind: 'new' } as const;

const RatedViewSchema = z.looseObject({ id: z.string(), rating: z.unknown().optional() });
const ListSchema = z.array(RatedViewSchema);
const PageSchema = z.object({ items: ListSchema });

const ratingsOf = (recipes: readonly z.infer<typeof RatedViewSchema>[]) =>
  Object.fromEntries(recipes.map(({ id, rating }) => [id, rating]));

const readsOfVotes = (statements: readonly string[]) =>
  statements.filter((statement) => /\brecipe_votes\b/.test(statement));

describe('Score « Recommandé » servi avec chaque recette', () => {
  let scene: GroupRecipesScene;
  let ana: TestSession;

  const voteOn = async (recipeId: string, up: number, down: number) => {
    const votes = createDrizzleVoteStore(scene.db);
    const values = [...Array<1>(up).fill(1), ...Array<-1>(down).fill(-1)];
    assert(values.length <= VOTERS.length, 'pas assez de votants');
    for (const [index, value] of values.entries()) {
      const voter = VOTERS[index];
      assert(voter, 'votant attendu');
      assert(await votes.cast(voter, recipeId, value, unrestrictedScope), 'vote refusé');
    }
  };

  const shareWithGroup = async (group: string, title: string) => {
    const created = await scene.recipes.createInGroup(
      aCreateRecipeInput({ title }),
      UserIdSchema.parse(ana.userId),
      GroupIdSchema.parse(group),
    );
    assert(created, `recette « ${title} » refusée pour le groupe`);
    return created.id;
  };

  beforeEach(async () => {
    scene = await groupRecipesScene(clock);
    ana = await openSession(scene);
    await scene.db
      .insert(users)
      .values(VOTERS.map((id) => ({ id, name: id, email: `${id}@famille.example` })));
  });

  afterEach(async () => {
    await scene.dispose();
  });

  describe('valeur du score', () => {
    it('donne au catalogue 80 % sur 5 votes à 4 pour 1 contre, « nouvelle » sous 5 votes', async () => {
      await voteOn(first, 4, 1);
      await voteOn(second, 2, 1);

      const res = await scene.app.request('/api/recipes');

      expect(res.status).toBe(200);
      expect(ratingsOf(ListSchema.parse(await res.json()))).toEqual({
        ...Object.fromEntries(INITIAL_RECIPES.map(({ id }) => [id, NEW])),
        [first]: { kind: 'rated', percent: 80, votes: 5 },
      });
    });

    it('donne à la fiche le même score que le catalogue', async () => {
      await voteOn(first, 4, 1);
      await voteOn(second, 2, 1);

      const fiches = await Promise.all(
        [first, second].map(async (id) => {
          const res = await scene.app.request(`/api/recipes/${id}`);
          expect(res.status).toBe(200);
          return RatedViewSchema.parse(await res.json());
        }),
      );

      expect(ratingsOf(fiches)).toEqual({
        [first]: { kind: 'rated', percent: 80, votes: 5 },
        [second]: NEW,
      });
    });

    it('rend une recette tout juste créée sans score', async () => {
      const res = await ana.request('/api/recipes', jsonRequest('POST', aCreateRecipeInput()));

      expect(res.status).toBe(201);
      expect(RatedViewSchema.parse(await res.json()).rating).toEqual(NEW);
    });

    it('donne le score aux recettes de la page d’un groupe', async () => {
      const martin = await createGroup(ana, aCreateGroupInput({ name: 'Famille Martin' }));
      const gratin = await shareWithGroup(martin, 'Gratin des Martin');
      const quiche = await shareWithGroup(martin, 'Quiche des Martin');
      await voteOn(gratin, 5, 0);

      const res = await ana.request(groupRecipesPath(martin));

      expect(res.status).toBe(200);
      expect(ratingsOf(PageSchema.parse(await res.json()).items)).toEqual({
        [gratin]: { kind: 'rated', percent: 100, votes: 5 },
        [quiche]: NEW,
      });
    });
  });

  describe('lecture des votes d’une liste', () => {
    it('lit les votes de tout le catalogue en une seule instruction', async () => {
      await voteOn(first, 4, 1);
      await voteOn(second, 1, 0);
      await voteOn(third, 0, 2);
      scene.statements.length = 0;

      const res = await scene.app.request('/api/recipes');

      expect(res.status).toBe(200);
      expect(readsOfVotes(scene.statements)).toHaveLength(1);
    });

    it('lit les votes de la page d’un groupe en une seule instruction', async () => {
      const martin = await createGroup(ana, aCreateGroupInput({ name: 'Famille Martin' }));
      for (const title of ['Gratin des Martin', 'Quiche des Martin', 'Tarte des Martin']) {
        await voteOn(await shareWithGroup(martin, title), 1, 1);
      }
      scene.statements.length = 0;

      const res = await ana.request(groupRecipesPath(martin));

      expect(res.status).toBe(200);
      expect(readsOfVotes(scene.statements)).toHaveLength(1);
    });

    it('ne lit aucun vote quand la recherche ne trouve aucune recette', async () => {
      await voteOn(first, 4, 1);
      scene.statements.length = 0;

      const res = await scene.app.request('/api/recipes?q=introuvable-nulle-part');

      expect(await res.json()).toEqual([]);
      expect(readsOfVotes(scene.statements)).toEqual([]);
    });
  });
});
