import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes.js';
import type { Clock } from '../rate-limit.js';
import { openAdminSession } from '../testing/admin.js';
import { aCreateGroupInput } from '../testing/group-builder.js';
import {
  createGroup,
  groupPath,
  groupRecipesScene,
  type GroupRecipesScene,
  issueLink,
  joinWith,
  jsonRequest,
  problemResponse,
  receivedProblem,
} from '../testing/groups.js';
import { hideRecipe } from '../testing/moderation.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { aTestUser, browserRequest, openSession, type TestSession } from '../testing/session.js';

const T0 = Date.UTC(2026, 10, 14, 9, 0, 30);
const clock: Clock = { now: () => T0 };
const UNKNOWN_GROUP = '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d';
const PUBLIC = { kind: 'public' } as const;
const PRIVATE = { kind: 'private' } as const;

const [DEMO_RECIPE] = INITIAL_RECIPES;
assert(DEMO_RECIPE, 'recette de démonstration attendue');

const IdSchema = z.object({ id: z.string() });
const VisibilitySchema = z.looseObject({ visibility: z.looseObject({ kind: z.string() }) });
const CatalogueSchema = z.array(IdSchema);

const recipePath = (id: string) => `/api/recipes/${encodeURIComponent(id)}`;
const visibilityPath = (id: string) => `${recipePath(id)}/visibility`;

const changeVisibility = (session: TestSession, id: string, body: unknown, ip = '203.0.113.10') =>
  session.request(visibilityPath(id), {
    ...jsonRequest('PUT', body),
    headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
  });

describe('PUT /api/recipes/:id/visibility', () => {
  let scene: GroupRecipesScene;
  let ana: TestSession;
  let bob: TestSession;
  let cleo: TestSession;
  let admin: TestSession;
  let martin: string;
  let bobsGroup: string;
  let groupRecipe: string;
  let privateRecipe: string;
  let publicRecipe: string;

  const created = async (session: TestSession, title: string, visibleTo: object = PUBLIC) => {
    const res = await session.request(
      '/api/recipes',
      jsonRequest('POST', { ...aCreateRecipeInput({ title }), visibleTo }),
    );
    assert(res.status === 201, `création de « ${title} » refusée (${String(res.status)})`);
    return IdSchema.parse(await res.json()).id;
  };

  /** Une recette privée naît du départ de son autrice d'un groupe où elle était seule. */
  const privateOf = async (session: TestSession, title: string) => {
    const drafts = await createGroup(session, aCreateGroupInput({ name: 'Brouillons' }));
    const id = await created(session, title, { kind: 'group', groupId: drafts });
    const left = await session.request(`${groupPath(drafts)}/membership`, { method: 'DELETE' });
    assert(left.status === 200, 'départ des brouillons refusé');
    return { id, drafts };
  };

  const visibilityFor = async (session: TestSession, id: string) => {
    const res = await session.request(recipePath(id));
    if (res.status !== 200) return res.status;
    return VisibilitySchema.parse(await res.json()).visibility;
  };

  const visitorStatus = async (id: string) => (await scene.app.request(recipePath(id))).status;

  beforeEach(async () => {
    scene = await groupRecipesScene(clock);
    ana = await openSession(scene);
    bob = await openSession(scene, aTestUser({ name: 'Bob', email: 'bob@famille.example' }));
    cleo = await openSession(scene, aTestUser({ name: 'Cléo', email: 'cleo@famille.example' }));
    admin = await openAdminSession(scene);
    martin = await createGroup(ana, aCreateGroupInput({ name: 'Famille Martin' }));
    bobsGroup = await createGroup(bob, aCreateGroupInput({ name: 'Amis du jeudi' }));
    await joinWith(cleo, await issueLink(ana, martin));
    groupRecipe = await created(ana, 'Gratin des Martin', { kind: 'group', groupId: martin });
    privateRecipe = (await privateOf(ana, 'Carnet d’Ana')).id;
    publicRecipe = await created(ana, 'Tarte d’Ana');
  });

  afterEach(async () => {
    await scene.dispose();
  });

  describe('rendre publique', () => {
    it('rend publique une recette de groupe : 200, la fiche à jour, lue alors par un visiteur', async () => {
      const res = await changeVisibility(ana, groupRecipe, PUBLIC);

      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('application/json');
      const body: unknown = await res.json();
      expect(body).toMatchObject({ id: groupRecipe, canEdit: true, visibility: PUBLIC });
      expect(body).toEqual(await (await ana.request(recipePath(groupRecipe))).json());
      expect(await visitorStatus(groupRecipe)).toBe(200);
      const catalogue = CatalogueSchema.parse(
        await (await scene.app.request('/api/recipes')).json(),
      );
      expect(catalogue.map(({ id }) => id)).toContain(groupRecipe);
    });

    it('rend publique une recette privée, lue alors par Bob', async () => {
      const res = await changeVisibility(ana, privateRecipe, PUBLIC);

      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ id: privateRecipe, visibility: PUBLIC });
      expect(await visibilityFor(bob, privateRecipe)).toEqual(PUBLIC);
    });

    it('répond 200 sur une recette déjà publique, sans la changer', async () => {
      const before: unknown = await (await ana.request(recipePath(publicRecipe))).json();

      const res = await changeVisibility(ana, publicRecipe, PUBLIC);

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual(before);
    });

    it('laisse l’autrice publier sa recette masquée, qui reste masquée aux autres', async () => {
      await hideRecipe(admin, groupRecipe);

      const res = await changeVisibility(ana, groupRecipe, PUBLIC);

      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ visibility: PUBLIC });
      expect(await visitorStatus(groupRecipe)).toBe(404);
      expect(await visibilityFor(cleo, groupRecipe)).toBe(404);
    });
  });

  describe('réserver à un groupe', () => {
    it('réserve une recette privée au groupe de l’autrice : 200, lue alors par Cléo, pas par Bob', async () => {
      const res = await changeVisibility(ana, privateRecipe, { kind: 'group', groupId: martin });

      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        id: privateRecipe,
        canEdit: true,
        visibility: { kind: 'group', groupId: martin, groupName: 'Famille Martin' },
      });
      expect(await visibilityFor(cleo, privateRecipe)).toEqual({
        kind: 'group',
        groupId: martin,
        groupName: 'Famille Martin',
      });
      expect(await visibilityFor(bob, privateRecipe)).toBe(404);
    });

    it.each([
      ['une recette publique', () => publicRecipe, PUBLIC],
      ['une recette déjà réservée au groupe', () => groupRecipe, 'group'],
    ] as const)(
      'refuse 409 RECIPE_NOT_PRIVATE pour %s, sans la changer',
      async (_case, recipe, kept) => {
        const res = await changeVisibility(ana, recipe(), { kind: 'group', groupId: martin });

        expect(await receivedProblem(res)).toEqual(problemResponse(409, 'RECIPE_NOT_PRIVATE'));
        expect(await visibilityFor(ana, recipe())).toEqual(
          kept === 'group' ? { kind: 'group', groupId: martin, groupName: 'Famille Martin' } : kept,
        );
      },
    );

    it('répond le même 422 GROUP_UNAVAILABLE pour un groupe inconnu, d’un autre ou supprimé, la recette restant privée', async () => {
      const { id, drafts } = await privateOf(ana, 'Second carnet d’Ana');

      const unknown = await changeVisibility(ana, id, { kind: 'group', groupId: UNKNOWN_GROUP });
      const foreign = await changeVisibility(ana, id, { kind: 'group', groupId: bobsGroup });
      const deleted = await changeVisibility(ana, id, { kind: 'group', groupId: drafts });

      const unknownBody: unknown = await unknown.json();
      expect(unknown.status).toBe(422);
      expect(unknownBody).toEqual({
        type: 'about:blank',
        title: 'Groupe indisponible',
        status: 422,
        code: 'GROUP_UNAVAILABLE',
      });
      expect([foreign.status, await foreign.json()]).toEqual([422, unknownBody]);
      expect([deleted.status, await deleted.json()]).toEqual([422, unknownBody]);
      expect(await visibilityFor(ana, id)).toEqual(PRIVATE);
    });
  });

  describe('autorisation', () => {
    it.each([
      ['rendre publique', PUBLIC],
      ['réserver', { kind: 'group', groupId: UNKNOWN_GROUP }],
    ])('refuse 401 sans session (%s)', async (_case, body) => {
      const res = await scene.app.request(
        visibilityPath(privateRecipe),
        browserRequest(jsonRequest('PUT', body)),
      );

      expect(await receivedProblem(res)).toEqual(problemResponse(401));
      expect(await visibilityFor(ana, privateRecipe)).toEqual(PRIVATE);
    });

    it.each([
      ['Cléo, membre qui lit la recette de groupe', () => cleo],
      ['l’admin, qui lit toute recette par identifiant', () => admin],
    ])(
      'refuse 403 à %s, avec le refus des autres actions réservées à l’autrice',
      async (_case, intruder) => {
        const res = await changeVisibility(intruder(), groupRecipe, PUBLIC);
        const edit = await intruder().request(
          recipePath(groupRecipe),
          jsonRequest('PUT', { title: 'Gratin détourné' }),
        );

        expect(res.status).toBe(403);
        expect(edit.status).toBe(403);
        expect(await res.json()).toEqual(await edit.json());
        expect(await visibilityFor(ana, groupRecipe)).toEqual({
          kind: 'group',
          groupId: martin,
          groupName: 'Famille Martin',
        });
      },
    );

    it('refuse 403 à l’admin qui veut réserver la recette privée d’Ana', async () => {
      const res = await changeVisibility(admin, privateRecipe, { kind: 'group', groupId: martin });

      expect(res.status).toBe(403);
      expect(await visibilityFor(ana, privateRecipe)).toEqual(PRIVATE);
    });

    it.each([
      ['la recette de groupe', () => groupRecipe],
      ['la recette privée', () => privateRecipe],
    ])(
      'répond à Bob le 404 d’une recette inconnue pour %s, sans rien révéler',
      async (_case, id) => {
        const res = await changeVisibility(bob, id(), PUBLIC);
        const unknown = await changeVisibility(bob, 'recette-inconnue', PUBLIC);

        const text = await res.text();
        expect(res.status).toBe(404);
        expect(text).toBe(await unknown.text());
        expect(text).not.toContain('Martin');
        expect(text).not.toContain('Carnet');
        expect(await visibilityFor(ana, id())).not.toEqual(PUBLIC);
      },
    );

    it('répond 404 à Cléo pour la recette de groupe masquée, qu’elle ne lit plus', async () => {
      await hideRecipe(admin, groupRecipe);

      const res = await changeVisibility(cleo, groupRecipe, PUBLIC);

      expect(await receivedProblem(res)).toEqual(problemResponse(404));
    });

    it.each([
      ['rendre publique', () => PUBLIC],
      ['réserver', () => ({ kind: 'group', groupId: martin })],
    ])('refuse 403 sur une recette de démonstration sans autrice (%s)', async (_case, body) => {
      const res = await changeVisibility(ana, DEMO_RECIPE.id, body());

      expect(res.status).toBe(403);
      expect(await visitorStatus(DEMO_RECIPE.id)).toBe(200);
    });
  });

  describe('validation', () => {
    it.each([
      ['une cible privée', PRIVATE],
      ['un groupe sans identifiant', { kind: 'group' }],
      ['un groupe mal formé', { kind: 'group', groupId: 'pas-un-uuid' }],
      ['une audience inconnue', { kind: 'amis' }],
      ['un corps vide', {}],
    ])('refuse 400 %s, sans rien changer', async (_case, body) => {
      const res = await changeVisibility(ana, privateRecipe, body);

      expect(res.status).toBe(400);
      expect(res.headers.get('content-type')).toContain('application/problem+json');
      expect(await visibilityFor(ana, privateRecipe)).toEqual(PRIVATE);
    });

    it('refuse 400 un identifiant de recette trop long', async () => {
      const res = await changeVisibility(ana, 'x'.repeat(129), PUBLIC);

      expect(await receivedProblem(res)).toMatchObject({ status: 400 });
    });
  });

  describe('limite de débit', () => {
    it('limite les changements de visibilité à 10 par minute et par IP (429), sur un budget distinct des écritures', async () => {
      const statuses = [];
      for (let index = 0; index < 10; index++) {
        statuses.push((await changeVisibility(ana, publicRecipe, PUBLIC, '203.0.113.7')).status);
      }

      const blocked = await changeVisibility(ana, publicRecipe, PUBLIC, '203.0.113.7');
      const otherIp = await changeVisibility(ana, publicRecipe, PUBLIC, '198.51.100.9');
      const edit = await ana.request(recipePath(publicRecipe), {
        ...jsonRequest('PUT', { title: 'Tarte d’Ana' }),
        headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.7' },
      });

      expect(statuses).toEqual(Array<number>(10).fill(200));
      expect(blocked.headers.get('ratelimit-limit')).toBe('10');
      expect(blocked.headers.get('retry-after')).toBe('30');
      expect(await receivedProblem(blocked)).toEqual(problemResponse(429));
      expect(otherIp.status).toBe(200);
      expect(edit.status).toBe(200);
    });
  });
});
