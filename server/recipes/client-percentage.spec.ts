import { eq, sql } from 'drizzle-orm';
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { INITIAL_RECIPES } from '../../src/app/core/data/initial-recipes.js';
import { UserIdSchema } from '../auth/auth-service.js';
import { recipes } from '../db/schema.js';
import { GroupIdSchema } from '../groups/group-store.js';
import type { Clock } from '../rate-limit.js';
import { openAdminSession } from '../testing/admin.js';
import { aCreateGroupInput } from '../testing/group-builder.js';
import {
  createGroup,
  groupRecipesPath,
  groupRecipesScene,
  type GroupRecipesScene,
  issueLink,
  jsonRequest,
  joinWith,
  markPrivate,
} from '../testing/groups.js';
import { conversationMessagesPath, openConversation, sendMessage } from '../testing/messages.js';
import { adminRecipePath, recipeHiddenPath } from '../testing/moderation.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { aTestUser, openSession, type TestSession } from '../testing/session.js';

const clock: Clock = { now: () => Date.UTC(2026, 11, 2, 9, 0, 0) };
const TITLE = 'Gratin dauphinois d’Ana';
const STORED_PERCENTAGE = 73;

const [DEMO] = INITIAL_RECIPES;
assert(DEMO, 'recette de démonstration attendue');

/** Valeurs qu'un onglet resté sur un ancien bundle, ou un client quelconque, peut envoyer. */
const SENT = [87, 98, 12, 'élevé', null] as const;

/** Champs d'une recette servie sans bannière ni calories. */
const SERVED_FIELDS = [
  'canCopy',
  'canEdit',
  'category',
  'cookTimeMinutes',
  'createdAt',
  'difficulty',
  'hiddenAt',
  'id',
  'imageUrl',
  'ingredients',
  'prepTimeMinutes',
  'rating',
  'servings',
  'steps',
  'synopsis',
  'tags',
  'title',
  'visibility',
];

const ServedSchema = z.looseObject({ id: z.string(), title: z.string() });
const ListSchema = z.array(ServedSchema);
const BodySchema = z.union([
  ListSchema,
  z.object({ recipes: ListSchema }).transform((body) => body.recipes),
  z.object({ items: ListSchema }).transform((body) => body.items),
  ServedSchema.transform((recipe) => [recipe]),
]);

/** Les jeux de champs distincts des recettes intitulées `TITLE`. */
const servedFieldSets = (body: unknown) => [
  ...new Set(
    BodySchema.parse(body)
      .filter(({ title }) => title === TITLE)
      .map((recipe) => Object.keys(recipe).sort().join(' ')),
  ),
];

const recipePath = (id: string) => `/api/recipes/${encodeURIComponent(id)}`;

interface World {
  readonly scene: GroupRecipesScene;
  readonly ana: TestSession;
  readonly cleo: TestSession;
  readonly admin: TestSession;
  readonly martin: string;
  readonly published: string;
  readonly shared: string;
}

describe('Pourcentage envoyé par le client', () => {
  let world: World;

  const percentageOf = async (id: string) => {
    const [row] = await world.scene.db
      .select({ percentage: recipes.matchPercentage })
      .from(recipes)
      .where(eq(recipes.id, id));
    return row?.percentage;
  };

  beforeEach(async () => {
    const scene = await groupRecipesScene(clock);
    const ana = await openSession(scene);
    const cleo = await openSession(
      scene,
      aTestUser({ name: 'Cléo', email: 'cleo@famille.example' }),
    );
    const admin = await openAdminSession(scene);
    const martin = await createGroup(ana, aCreateGroupInput({ name: 'Famille Martin' }));
    await joinWith(cleo, await issueLink(ana, martin));
    const author = UserIdSchema.parse(ana.userId);
    const input = aCreateRecipeInput({ title: TITLE });
    const published = await scene.recipes.create(input, author);
    const shared = await scene.recipes.createInGroup(input, author, GroupIdSchema.parse(martin));
    assert(shared, 'recette de groupe refusée');
    await scene.db.execute(sql`UPDATE recipes SET match_percentage = ${STORED_PERCENTAGE}`);
    world = { scene, ana, cleo, admin, martin, published: published.id, shared: shared.id };
  });

  afterEach(async () => {
    await world.scene.dispose();
  });

  it.each(SENT)('est ignoré à la création (%j) : 201, ni servi ni stocké', async (sent) => {
    const input = aCreateRecipeInput({ title: 'Quiche d’Ana' });

    const res = await world.ana.request(
      '/api/recipes',
      jsonRequest('POST', { ...input, matchPercentage: sent }),
    );

    const body: unknown = await res.json();
    expect({ status: res.status, body }).toEqual({
      status: 201,
      body: {
        ...input,
        id: expect.any(String) as string,
        createdAt: expect.any(String) as string,
        canEdit: true,
        canCopy: true,
        hiddenAt: null,
        visibility: { kind: 'public' },
        rating: { kind: 'new' },
      },
    });
    expect(await percentageOf(ServedSchema.parse(body).id)).toBe(98);
  });

  it.each(SENT)(
    'est ignoré à la modification (%j) : le reste est enregistré, la valeur en base est intacte',
    async (sent) => {
      const path = recipePath(world.published);

      const res = await world.ana.request(
        path,
        jsonRequest('PUT', { servings: 6, matchPercentage: sent }),
      );

      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ id: world.published, servings: 6 });
      expect(await percentageOf(world.published)).toBe(STORED_PERCENTAGE);
    },
  );

  it('laisse la recette telle quelle quand il est le seul champ d’une modification', async () => {
    const path = recipePath(world.published);
    const before: unknown = await (await world.ana.request(path)).json();

    const res = await world.ana.request(path, jsonRequest('PUT', { matchPercentage: 87 }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(before);
    expect(await percentageOf(world.published)).toBe(STORED_PERCENTAGE);
  });

  it('est ignoré quand l’administration modifie une recette de démonstration', async () => {
    const res = await world.admin.request(
      adminRecipePath(DEMO.id),
      jsonRequest('PUT', { servings: 6, matchPercentage: 87 }),
    );

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ id: DEMO.id, servings: 6 });
    expect(await percentageOf(DEMO.id)).toBe(STORED_PERCENTAGE);
  });

  it('est ignoré à la copie, qui n’hérite pas non plus de la valeur de l’originale', async () => {
    const res = await world.ana.request(
      `${recipePath(world.published)}/copies`,
      jsonRequest('POST', { groupId: world.martin, matchPercentage: 87 }),
    );

    expect(res.status).toBe(201);
    const copy = ServedSchema.parse(await res.json());
    expect(copy['rating']).toEqual({ kind: 'new' });
    expect(await percentageOf(copy.id)).toBe(98);
    expect(await percentageOf(world.published)).toBe(STORED_PERCENTAGE);
  });

  it.each<{ response: string; request: (world: World) => Response | Promise<Response> }>([
    { response: 'le catalogue', request: ({ scene }) => scene.app.request('/api/recipes') },
    {
      response: 'la fiche',
      request: ({ scene, published }) => scene.app.request(recipePath(published)),
    },
    { response: '« mes recettes »', request: ({ ana }) => ana.request('/api/me/recipes') },
    {
      response: 'la page d’un groupe',
      request: ({ cleo, martin }) => cleo.request(groupRecipesPath(martin)),
    },
    {
      response: 'la création',
      request: ({ ana }) =>
        ana.request('/api/recipes', jsonRequest('POST', aCreateRecipeInput({ title: TITLE }))),
    },
    {
      response: 'la modification',
      request: ({ ana, published }) =>
        ana.request(recipePath(published), jsonRequest('PUT', { servings: 6 })),
    },
    {
      response: 'la copie',
      request: ({ ana, published, martin }) =>
        ana.request(`${recipePath(published)}/copies`, jsonRequest('POST', { groupId: martin })),
    },
    {
      response: 'la publication',
      request: ({ ana, shared }) =>
        ana.request(`${recipePath(shared)}/visibility`, jsonRequest('PUT', { kind: 'public' })),
    },
    {
      response: 'la réservation à un groupe',
      request: async ({ scene, ana, shared, martin }) => {
        await markPrivate(scene.db, shared);
        return ana.request(
          `${recipePath(shared)}/visibility`,
          jsonRequest('PUT', { kind: 'group', groupId: martin }),
        );
      },
    },
    {
      response: 'l’envoi d’un message qui cite la recette',
      request: async ({ ana, cleo, published }) =>
        ana.request(
          conversationMessagesPath(await openConversation(ana, cleo.userId)),
          jsonRequest('POST', { body: 'Essaie celle-ci.', recipeId: published }),
        ),
    },
    {
      response: 'le fil de messages qui cite la recette',
      request: async ({ ana, cleo, published }) => {
        const conversation = await openConversation(ana, cleo.userId);
        await sendMessage(ana, conversation, 'Essaie celle-ci.', published);
        return cleo.request(conversationMessagesPath(conversation));
      },
    },
    {
      response: 'le masquage par l’administration',
      request: ({ admin, published }) =>
        admin.request(recipeHiddenPath(published), { method: 'PUT' }),
    },
  ])('ne figure pas dans $response : exactement les champs du contrat', async ({ request }) => {
    const res = await request(world);

    expect(res.ok).toBe(true);
    expect(servedFieldSets(await res.json())).toEqual([SERVED_FIELDS.join(' ')]);
  });
});
