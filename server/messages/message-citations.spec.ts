import { sql } from 'drizzle-orm';
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { UserIdSchema } from '../auth/auth-service.js';
import { GroupIdSchema } from '../groups/group-store.js';
import type { Clock } from '../rate-limit.js';
import { anAdminUser, openAdminSession } from '../testing/admin.js';
import { aCreateGroupInput } from '../testing/group-builder.js';
import {
  createGroup,
  issueLink,
  joinWith,
  jsonRequest,
  markPrivate,
  mediaTypeOf,
  problemResponse,
  receivedProblem,
} from '../testing/groups.js';
import {
  citationScene,
  type CitationScene,
  conversationMessagesPath,
  openConversation,
  sendMessage,
} from '../testing/messages.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { aTestUser, openSession, type TestSession } from '../testing/session.js';

const T0 = Date.UTC(2026, 10, 17, 9, 0, 30);
const clock: Clock = { now: () => T0 };
const SENT_AT = new Date(T0).toISOString();
const HIDDEN = { at: new Date(T0 - 60_000) };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const BODY = 'Regarde celle-ci';

type Participant = 'Ana' | 'Cléo' | 'Bob' | 'Admin Martin';

const CONVERSATIONS = {
  'Ana–Cléo': ['Ana', 'Cléo'],
  'Ana–Bob': ['Ana', 'Bob'],
  'Ana–Admin Martin': ['Ana', 'Admin Martin'],
} as const satisfies Record<string, readonly [Participant, Participant]>;
type ConversationKey = keyof typeof CONVERSATIONS;

interface World {
  readonly scene: CitationScene;
  readonly sessions: Record<Participant, TestSession>;
  readonly martin: string;
  readonly jeudi: string;
  readonly conversations: Record<ConversationKey, string>;
}

interface CitedRecipe {
  readonly title: string;
  readonly imageUrl: string;
}

const citedRecipe = (slug: string): CitedRecipe => ({
  title: `Recette citée ${slug}`,
  imageUrl: `https://images.example/citee-${slug}.jpg`,
});

const userIdOf = (world: World, who: Participant) => UserIdSchema.parse(world.sessions[who].userId);

async function publicRecipe(world: World, author: Participant, cited: CitedRecipe) {
  const created = await world.scene.recipes.create(
    aCreateRecipeInput(cited),
    userIdOf(world, author),
  );
  return created.id;
}

async function groupRecipe(world: World, author: Participant, group: string, cited: CitedRecipe) {
  const created = await world.scene.recipes.createInGroup(
    aCreateRecipeInput(cited),
    userIdOf(world, author),
    GroupIdSchema.parse(group),
  );
  assert(created, `recette « ${cited.title} » refusée pour le groupe`);
  return created.id;
}

async function privateRecipe(world: World, author: Participant, cited: CitedRecipe) {
  const id = await publicRecipe(world, author, cited);
  await markPrivate(world.scene.db, id);
  return id;
}

async function hide(world: World, recipeId: string) {
  expect(await world.scene.recipes.setHidden(recipeId, HIDDEN)).not.toBeNull();
}

async function leaveMartin(world: World, who: Participant) {
  const left = await world.scene.groups.leave(
    GroupIdSchema.parse(world.martin),
    userIdOf(world, who),
  );
  assert(left.kind === 'left', `départ de ${who} refusé`);
}

interface RecipeSetup {
  readonly cited: CitedRecipe;
  readonly create: (world: World, cited: CitedRecipe) => Promise<string>;
  readonly afterSend?: (world: World, recipeId: string) => Promise<void>;
}

const RECIPES = {
  publique: {
    cited: citedRecipe('publique'),
    create: (world, cited) => publicRecipe(world, 'Ana', cited),
  },
  'publique masquée': {
    cited: citedRecipe('masquee'),
    create: async (world, cited) => {
      const id = await publicRecipe(world, 'Ana', cited);
      await hide(world, id);
      return id;
    },
  },
  'de « Famille Martin »': {
    cited: citedRecipe('martin'),
    create: (world, cited) => groupRecipe(world, 'Ana', world.martin, cited),
  },
  'privée de l’expéditrice': {
    cited: citedRecipe('privee-ana'),
    create: (world, cited) => privateRecipe(world, 'Ana', cited),
  },
  'privée de son expéditrice Cléo': {
    cited: citedRecipe('privee-cleo'),
    create: (world, cited) => privateRecipe(world, 'Cléo', cited),
  },
  'supprimée après l’envoi': {
    cited: citedRecipe('supprimee'),
    create: (world, cited) => publicRecipe(world, 'Ana', cited),
    afterSend: async (world, recipeId) => {
      expect(await world.scene.recipes.delete(recipeId)).toBe(true);
    },
  },
  'de groupe devenue privée après l’envoi': {
    cited: citedRecipe('devenue-privee'),
    create: (world, cited) => groupRecipe(world, 'Ana', world.martin, cited),
    afterSend: (world, recipeId) => markPrivate(world.scene.db, recipeId),
  },
  'de groupe, groupe quitté par Cléo après l’envoi': {
    cited: citedRecipe('groupe-quitte'),
    create: (world, cited) => groupRecipe(world, 'Ana', world.martin, cited),
    afterSend: (world) => leaveMartin(world, 'Cléo'),
  },
  'masquée après l’envoi': {
    cited: citedRecipe('masquee-apres'),
    create: (world, cited) => publicRecipe(world, 'Ana', cited),
    afterSend: (world, recipeId) => hide(world, recipeId),
  },
} as const satisfies Record<string, RecipeSetup>;
type RecipeKey = keyof typeof RECIPES;

interface CitationCase {
  readonly recipe: RecipeKey;
  readonly conversation: ConversationKey;
  readonly sender: Participant;
  readonly cardFor: readonly Participant[];
}

/** Bob ne partage que « Voisins » avec Ana ; Admin Martin est administrateur et membre de « Famille Martin ». */
const CASES: readonly CitationCase[] = [
  { recipe: 'publique', conversation: 'Ana–Cléo', sender: 'Ana', cardFor: ['Ana', 'Cléo'] },
  { recipe: 'publique', conversation: 'Ana–Bob', sender: 'Ana', cardFor: ['Ana', 'Bob'] },
  {
    recipe: 'publique',
    conversation: 'Ana–Admin Martin',
    sender: 'Ana',
    cardFor: ['Ana', 'Admin Martin'],
  },
  { recipe: 'publique masquée', conversation: 'Ana–Cléo', sender: 'Ana', cardFor: ['Ana'] },
  { recipe: 'publique masquée', conversation: 'Ana–Bob', sender: 'Ana', cardFor: ['Ana'] },
  {
    recipe: 'publique masquée',
    conversation: 'Ana–Admin Martin',
    sender: 'Ana',
    cardFor: ['Ana', 'Admin Martin'],
  },
  {
    recipe: 'de « Famille Martin »',
    conversation: 'Ana–Cléo',
    sender: 'Ana',
    cardFor: ['Ana', 'Cléo'],
  },
  { recipe: 'de « Famille Martin »', conversation: 'Ana–Bob', sender: 'Ana', cardFor: ['Ana'] },
  {
    recipe: 'de « Famille Martin »',
    conversation: 'Ana–Admin Martin',
    sender: 'Ana',
    cardFor: ['Ana', 'Admin Martin'],
  },
  { recipe: 'privée de l’expéditrice', conversation: 'Ana–Cléo', sender: 'Ana', cardFor: ['Ana'] },
  {
    recipe: 'privée de l’expéditrice',
    conversation: 'Ana–Admin Martin',
    sender: 'Ana',
    cardFor: ['Ana'],
  },
  {
    recipe: 'privée de son expéditrice Cléo',
    conversation: 'Ana–Cléo',
    sender: 'Cléo',
    cardFor: ['Cléo'],
  },
  { recipe: 'supprimée après l’envoi', conversation: 'Ana–Cléo', sender: 'Ana', cardFor: [] },
  {
    recipe: 'de groupe devenue privée après l’envoi',
    conversation: 'Ana–Cléo',
    sender: 'Ana',
    cardFor: ['Ana'],
  },
  {
    recipe: 'de groupe, groupe quitté par Cléo après l’envoi',
    conversation: 'Ana–Cléo',
    sender: 'Ana',
    cardFor: ['Ana'],
  },
  { recipe: 'masquée après l’envoi', conversation: 'Ana–Cléo', sender: 'Ana', cardFor: ['Ana'] },
  {
    recipe: 'masquée après l’envoi',
    conversation: 'Ana–Admin Martin',
    sender: 'Ana',
    cardFor: ['Ana', 'Admin Martin'],
  },
];

const CatalogueSchema = z.array(z.looseObject({ id: z.string() }));

/** La recette jointe est celle que le lecteur voit dans son propre catalogue. */
async function catalogueEntry(session: TestSession, recipeId: string) {
  const res = await session.request('/api/recipes');
  const entry = CatalogueSchema.parse(await res.json()).find((recipe) => recipe.id === recipeId);
  assert(entry, `recette ${recipeId} absente du catalogue du lecteur`);
  return entry;
}

async function openWorld(): Promise<World> {
  const scene = await citationScene(clock);
  const person = (name: string, email: string) => openSession(scene, aTestUser({ name, email }));
  const sessions: Record<Participant, TestSession> = {
    Ana: await openSession(scene),
    Cléo: await person('Cléo', 'cleo@famille.example'),
    Bob: await person('Bob', 'bob@famille.example'),
    'Admin Martin': await openAdminSession(
      scene,
      anAdminUser({ name: 'Admin Martin', email: 'admin.martin@famille.example' }),
    ),
  };
  const martin = await createGroup(sessions.Ana, aCreateGroupInput({ name: 'Famille Martin' }));
  const martinLink = await issueLink(sessions.Ana, martin);
  await joinWith(sessions.Cléo, martinLink);
  await joinWith(sessions['Admin Martin'], martinLink);
  const voisins = await createGroup(sessions.Ana, aCreateGroupInput({ name: 'Voisins' }));
  await joinWith(sessions.Bob, await issueLink(sessions.Ana, voisins));
  const jeudi = await createGroup(sessions.Bob, aCreateGroupInput({ name: 'Amis du jeudi' }));
  const conversations: Record<ConversationKey, string> = {
    'Ana–Cléo': await openConversation(sessions.Ana, sessions.Cléo.userId),
    'Ana–Bob': await openConversation(sessions.Ana, sessions.Bob.userId),
    'Ana–Admin Martin': await openConversation(sessions.Ana, sessions['Admin Martin'].userId),
  };
  return { scene, sessions, martin, jeudi, conversations };
}

describe('Messagerie — citer une recette', () => {
  let world: World;

  const countMessages = async () => {
    const result = await world.scene.db.execute(sql`SELECT count(*)::int AS n FROM messages`);
    return z.object({ rows: z.tuple([z.object({ n: z.number() })]) }).parse(result).rows[0].n;
  };

  const cite = (from: Participant, conversation: ConversationKey, recipeId: string) =>
    world.sessions[from].request(
      conversationMessagesPath(world.conversations[conversation]),
      jsonRequest('POST', { body: BODY, recipeId }),
    );

  beforeEach(async () => {
    world = await openWorld();
  });

  afterEach(async () => {
    await world.scene.dispose();
  });

  describe('lecture du fil', () => {
    it.each(CASES)(
      'recette $recipe citée par $sender dans $conversation : carte pour $cardFor',
      async ({ recipe, conversation, sender, cardFor }) => {
        const setup: RecipeSetup = RECIPES[recipe];
        const recipeId = await setup.create(world, setup.cited);
        const conversationId = world.conversations[conversation];
        const messageId = await sendMessage(world.sessions[sender], conversationId, BODY, recipeId);
        await setup.afterSend?.(world, recipeId);

        for (const reader of CONVERSATIONS[conversation]) {
          const readable = cardFor.includes(reader);
          const session = world.sessions[reader];
          const expectedRecipes = readable ? [await catalogueEntry(session, recipeId)] : [];

          const res = await session.request(conversationMessagesPath(conversationId));
          const text = await res.text();

          expect(res.status).toBe(200);
          const body: unknown = JSON.parse(text);
          expect(body).toEqual(
            expect.objectContaining({
              items: [
                {
                  id: messageId,
                  body: BODY,
                  sentAt: SENT_AT,
                  fromViewer: reader === sender,
                  citation: readable ? { kind: 'recipe', recipeId } : { kind: 'unavailable' },
                },
              ],
              recipes: expectedRecipes,
            }),
          );
          if (!readable) {
            for (const secret of [recipeId, setup.cited.title, setup.cited.imageUrl]) {
              expect(text).not.toContain(secret);
            }
          }
        }
      },
    );

    it('résout toutes les citations d’une page en une seule lecture des recettes, chaque recette jointe une fois', async () => {
      const conversationId = world.conversations['Ana–Cléo'];
      const tarte = await publicRecipe(world, 'Ana', citedRecipe('tarte'));
      const gratin = await groupRecipe(world, 'Ana', world.martin, citedRecipe('gratin'));
      const carnet = await privateRecipe(world, 'Ana', citedRecipe('carnet'));
      for (const recipeId of [tarte, gratin, tarte, carnet, null]) {
        await sendMessage(world.sessions.Ana, conversationId, BODY, recipeId);
      }
      world.scene.statements.length = 0;

      const res = await world.sessions.Cléo.request(conversationMessagesPath(conversationId));
      const recipeReads = world.scene.statements.filter((statement) =>
        /\bfrom "recipes"/i.test(statement),
      );

      expect(recipeReads).toHaveLength(1);
      const thread = z
        .object({
          items: z.array(z.object({ citation: z.unknown() })),
          recipes: z.array(z.object({ id: z.string() })),
        })
        .parse(await res.json());
      expect(thread.recipes.map((recipe) => recipe.id).sort()).toEqual([tarte, gratin].sort());
      expect(
        thread.items
          .map((item) => item.citation)
          .filter((citation) => citation !== null)
          .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
      ).toEqual(
        [
          { kind: 'recipe', recipeId: tarte },
          { kind: 'recipe', recipeId: tarte },
          { kind: 'recipe', recipeId: gratin },
          { kind: 'unavailable' },
        ].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
      );
    });
  });

  describe('envoi', () => {
    it('publie la citation d’une recette lisible et joint la recette telle que l’expéditrice la voit', async () => {
      const gratin = await groupRecipe(world, 'Ana', world.martin, citedRecipe('gratin'));
      const expected = await catalogueEntry(world.sessions.Ana, gratin);

      const res = await cite('Ana', 'Ana–Cléo', gratin);

      expect([res.status, mediaTypeOf(res)]).toEqual([201, 'application/json']);
      expect(await res.json()).toEqual({
        item: {
          id: expect.stringMatching(UUID) as unknown,
          body: BODY,
          sentAt: SENT_AT,
          fromViewer: true,
          citation: { kind: 'recipe', recipeId: gratin },
        },
        recipes: [expected],
      });
    });

    it('refuse par une même réponse 422 une recette inconnue, privée d’autrui, d’un groupe non partagé ou masquée d’autrui, sans rien enregistrer', async () => {
      const privateOfCleo = citedRecipe('privee-cleo');
      const ofJeudi = citedRecipe('jeudi');
      const hiddenOfCleo = citedRecipe('masquee-cleo');
      const hidden = await publicRecipe(world, 'Cléo', hiddenOfCleo);
      await hide(world, hidden);
      const refused = [
        'recette-inconnue',
        await privateRecipe(world, 'Cléo', privateOfCleo),
        await groupRecipe(world, 'Bob', world.jeudi, ofJeudi),
        hidden,
      ];

      const responses: Response[] = [];
      for (const recipeId of refused) responses.push(await cite('Ana', 'Ana–Cléo', recipeId));
      const bodies = await Promise.all(responses.map((res) => res.clone().text()));
      const [first] = responses;
      assert(first, 'réponse attendue');

      expect(responses.map((res) => [res.status, mediaTypeOf(res)])).toEqual(
        Array(4).fill([422, 'application/problem+json']),
      );
      expect(await receivedProblem(first)).toEqual(problemResponse(422, 'RECIPE_UNAVAILABLE'));
      expect(new Set(bodies).size).toBe(1);
      for (const secret of [privateOfCleo, ofJeudi, hiddenOfCleo].flatMap((cited) => [
        cited.title,
        cited.imageUrl,
      ])) {
        expect(bodies.join()).not.toContain(secret);
      }
      expect(await countMessages()).toBe(0);
    });

    it('refuse 422 à l’administration de citer une recette privée d’autrui, sans rien enregistrer', async () => {
      const carnet = await privateRecipe(world, 'Ana', citedRecipe('carnet'));

      const res = await cite('Admin Martin', 'Ana–Admin Martin', carnet);

      expect(await receivedProblem(res)).toEqual(problemResponse(422, 'RECIPE_UNAVAILABLE'));
      expect(await countMessages()).toBe(0);
    });

    it('refuse 422 de citer la recette d’un groupe quitté, sans rien enregistrer', async () => {
      const gratin = await groupRecipe(world, 'Ana', world.martin, citedRecipe('gratin'));
      await leaveMartin(world, 'Admin Martin');
      await joinWith(
        world.sessions['Admin Martin'],
        await issueLink(world.sessions.Bob, world.jeudi),
      );
      const withBob = await openConversation(
        world.sessions['Admin Martin'],
        world.sessions.Bob.userId,
      );

      const res = await world.sessions['Admin Martin'].request(
        conversationMessagesPath(withBob),
        jsonRequest('POST', { body: BODY, recipeId: gratin }),
      );

      expect(await receivedProblem(res)).toEqual(problemResponse(422, 'RECIPE_UNAVAILABLE'));
      expect(await countMessages()).toBe(0);
    });
  });
});
