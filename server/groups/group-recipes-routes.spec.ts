import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { UserIdSchema } from '../auth/auth-service.js';
import type { Clock } from '../rate-limit.js';
import type { StoredRecipe } from '../store.js';
import { anAdminUser, openAdminSession } from '../testing/admin.js';
import { aCreateGroupInput } from '../testing/group-builder.js';
import {
  createGroup,
  groupRecipesPath,
  groupRecipesScene,
  type GroupRecipesScene,
  issueLink,
  joinWith,
  mediaTypeOf,
  problemResponse,
  receivedProblem,
} from '../testing/groups.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { aTestUser, openSession, type TestSession } from '../testing/session.js';
import { GroupIdSchema } from './group-store.js';

const T0 = Date.UTC(2026, 10, 14, 9, 0, 0);
const clock: Clock = { now: () => T0 };
const UNKNOWN_GROUP_ID = '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d';

const PageSchema = z.object({
  items: z.array(z.looseObject({ id: z.string() })),
  nextCursor: z.string().nullable(),
});

const tokenOf = (json: string) => Buffer.from(json, 'utf8').toString('base64url');

const idsOf = (recipes: readonly { readonly id: string }[]) => recipes.map((recipe) => recipe.id);

const newestFirst = (recipes: readonly StoredRecipe[]) =>
  [...recipes].sort(
    (a, b) => b.createdAt.localeCompare(a.createdAt) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
  );

async function pageOf(res: Response) {
  expect(res.status).toBe(200);
  return PageSchema.parse(await res.json());
}

describe('GET /api/groups/:id/recipes', () => {
  let scene: GroupRecipesScene;
  let ana: TestSession;
  let cleo: TestSession;
  let bob: TestSession;
  let martin: string;
  let martinLink: string;

  const shareWithMartin = async (author: TestSession, title: string) => {
    const created = await scene.recipes.createInGroup(
      aCreateRecipeInput({ title }),
      UserIdSchema.parse(author.userId),
      GroupIdSchema.parse(martin),
    );
    assert(created, `recette « ${title} » refusée pour le groupe`);
    return created;
  };

  const shareMany = async (count: number) => {
    const shared: StoredRecipe[] = [];
    for (let index = 1; index <= count; index++) {
      shared.push(await shareWithMartin(index % 2 === 0 ? cleo : ana, `Recette ${String(index)}`));
    }
    return newestFirst(shared);
  };

  beforeEach(async () => {
    scene = await groupRecipesScene(clock);
    ana = await openSession(scene);
    cleo = await openSession(scene, aTestUser({ name: 'Cléo', email: 'cleo@famille.example' }));
    bob = await openSession(scene, aTestUser({ name: 'Bob', email: 'bob@famille.example' }));
    martin = await createGroup(ana, aCreateGroupInput({ name: 'Famille Martin' }));
    martinLink = await issueLink(ana, martin);
    await joinWith(cleo, martinLink);
  });

  afterEach(async () => {
    await scene.dispose();
  });

  describe('lire', () => {
    it('rend à un membre les seules recettes du groupe, les plus récentes d’abord, telles que la fiche les lui sert', async () => {
      await scene.recipes.create(
        aCreateRecipeInput({ title: 'Tarte publique d’Ana' }),
        UserIdSchema.parse(ana.userId),
      );
      const jeudi = await createGroup(bob, aCreateGroupInput({ name: 'Amis du jeudi' }));
      await scene.recipes.createInGroup(
        aCreateRecipeInput({ title: 'Quiche du jeudi' }),
        UserIdSchema.parse(bob.userId),
        GroupIdSchema.parse(jeudi),
      );
      const shared = newestFirst([
        await shareWithMartin(ana, 'Gratin des Martin'),
        await shareWithMartin(cleo, 'Clafoutis de Cléo'),
      ]);
      const fiches: unknown[] = [];
      for (const recipe of shared) {
        fiches.push(await (await cleo.request(`/api/recipes/${recipe.id}`)).json());
      }

      const res = await cleo.request(groupRecipesPath(martin));

      expect([res.status, mediaTypeOf(res), res.headers.get('cache-control')]).toEqual([
        200,
        'application/json',
        'no-store',
      ]);
      expect(await res.json()).toEqual({ items: fiches, nextCursor: null });
    });

    it('cache aux membres une recette masquée, pas à son autrice ni à l’administration membre du groupe', async () => {
      const gratin = await shareWithMartin(ana, 'Gratin des Martin');
      const clafoutis = await shareWithMartin(ana, 'Clafoutis des Martin');
      await scene.recipes.setHidden(clafoutis.id, { at: new Date(T0) });
      const adminMartin = await openAdminSession(
        scene,
        anAdminUser({ name: 'Admin Martin', email: 'admin.martin@famille.example' }),
      );
      await joinWith(adminMartin, martinLink);

      const forMember = await pageOf(await cleo.request(groupRecipesPath(martin)));
      const forAuthor = await pageOf(await ana.request(groupRecipesPath(martin)));
      const forModerator = await pageOf(await adminMartin.request(groupRecipesPath(martin)));

      expect(idsOf(forMember.items)).toEqual([gratin.id]);
      expect(idsOf(forAuthor.items).sort()).toEqual([gratin.id, clafoutis.id].sort());
      expect(idsOf(forModerator.items).sort()).toEqual([gratin.id, clafoutis.id].sort());
    });
  });

  describe('paginer', () => {
    it('rend 12 recettes par défaut, puis la suite au curseur, sans curseur à la fin', async () => {
      const shared = await shareMany(14);

      const firstPage = await pageOf(await ana.request(groupRecipesPath(martin)));
      assert(firstPage.nextCursor, 'un curseur vers la suite est attendu');
      const secondPage = await pageOf(
        await ana.request(
          groupRecipesPath(martin, `cursor=${encodeURIComponent(firstPage.nextCursor)}`),
        ),
      );

      expect(idsOf(firstPage.items)).toEqual(idsOf(shared.slice(0, 12)));
      expect(idsOf(secondPage.items)).toEqual(idsOf(shared.slice(12)));
      expect(secondPage.nextCursor).toBeNull();
    });

    it('parcourt toutes les pages sans doublon ni trou', async () => {
      const shared = await shareMany(7);

      const seen: string[][] = [];
      let cursor: string | null = null;
      do {
        const query: string =
          cursor === null ? 'limit=3' : `limit=3&cursor=${encodeURIComponent(cursor)}`;
        const page = await pageOf(await cleo.request(groupRecipesPath(martin, query)));
        seen.push(idsOf(page.items));
        cursor = page.nextCursor;
      } while (cursor !== null && seen.length < 10);

      expect(seen.map((ids) => ids.length)).toEqual([3, 3, 1]);
      expect(seen.flat()).toEqual(idsOf(shared));
    });

    it('rend jusqu’à 48 recettes par page', async () => {
      const shared = await shareMany(49);

      const page = await pageOf(await ana.request(groupRecipesPath(martin, 'limit=48')));

      expect(idsOf(page.items)).toEqual(idsOf(shared.slice(0, 48)));
      expect(page.nextCursor).not.toBeNull();
    });

    it('rend une seule recette par page à la limite basse', async () => {
      const shared = await shareMany(2);

      const page = await pageOf(await ana.request(groupRecipesPath(martin, 'limit=1')));

      expect(idsOf(page.items)).toEqual(idsOf(shared.slice(0, 1)));
      expect(page.nextCursor).not.toBeNull();
    });

    it.each([
      { label: 'zéro', limit: '0' },
      { label: 'quarante-neuf', limit: '49' },
      { label: 'négative', limit: '-1' },
      { label: 'décimale', limit: '2.5' },
      { label: 'non numérique', limit: 'dix' },
    ])('refuse 400 une limite $label', async ({ limit }) => {
      const res = await ana.request(groupRecipesPath(martin, `limit=${limit}`));

      expect(await receivedProblem(res)).toEqual(problemResponse(400));
    });

    it.each([
      { label: 'hors base64url', cursor: '@@@!!!' },
      { label: 'qui n’est pas du JSON', cursor: tokenOf('pas du json') },
      { label: 'sans date', cursor: tokenOf('{"id":"r-1"}') },
      { label: 'à la date invalide', cursor: tokenOf('{"createdAt":"hier","id":"r-1"}') },
      {
        label: 'à l’identifiant vide',
        cursor: tokenOf('{"createdAt":"2026-11-14T09:00:00.000Z","id":""}'),
      },
      { label: 'vide', cursor: '' },
      { label: 'de plus de 200 caractères', cursor: 'A'.repeat(201) },
    ])('refuse 400 un curseur $label', async ({ cursor }) => {
      const res = await ana.request(
        groupRecipesPath(martin, `cursor=${encodeURIComponent(cursor)}`),
      );

      expect(await receivedProblem(res)).toEqual(problemResponse(400));
    });
  });

  describe('refuser', () => {
    it('refuse 401 sans session', async () => {
      const res = await scene.app.request(groupRecipesPath(martin));

      expect(await receivedProblem(res)).toEqual(problemResponse(401));
    });

    it('répond la même 404 à un non-membre, à une personne partie, à l’administration hors du groupe, pour un groupe inconnu et un identifiant non UUID, alors qu’un membre lit la page', async () => {
      await shareWithMartin(ana, 'Gratin secret des Martin');
      const eve = await openSession(
        scene,
        aTestUser({ name: 'Ève', email: 'eve@famille.example' }),
      );
      await joinWith(eve, martinLink);
      const left = await eve.request(`/api/groups/${martin}/membership`, { method: 'DELETE' });
      expect(left.status).toBe(200);
      const admin = await openAdminSession(scene);

      const refused = [
        await bob.request(groupRecipesPath(martin)),
        await eve.request(groupRecipesPath(martin)),
        await admin.request(groupRecipesPath(martin)),
        await ana.request(groupRecipesPath(UNKNOWN_GROUP_ID)),
        await ana.request(groupRecipesPath('pas-un-uuid')),
      ];
      const member = await cleo.request(groupRecipesPath(martin));

      const bodies = await Promise.all(refused.map((res) => res.text()));
      expect(refused.map((res) => [res.status, mediaTypeOf(res)])).toEqual(
        refused.map(() => [404, 'application/problem+json']),
      );
      expect(new Set(bodies).size).toBe(1);
      for (const secret of ['Famille Martin', 'Gratin secret des Martin']) {
        expect(bodies[0]).not.toContain(secret);
      }
      expect(member.status).toBe(200);
    });
  });
});
