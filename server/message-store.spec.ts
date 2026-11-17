import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { UserIdSchema, type UserId } from './auth/auth-service.js';
import {
  type ConversationId,
  ConversationIdSchema,
  type MessageStore,
} from './messages/message-store.js';
import { ana, bob, cleo, eve } from './testing/group-audience.js';
import {
  aSendMessageInput,
  joinGroup,
  leaveGroup,
  type MessageHarness,
  messageHarnesses,
  type MessagingWorld,
  seedMessaging,
} from './testing/messages.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const T0 = Date.UTC(2026, 10, 16, 9, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1000);
const UNKNOWN_CONVERSATION = ConversationIdSchema.parse('6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d');
const FIRST_PAGE = { after: null, limit: 30 } as const;

describe.each(Object.entries(messageHarnesses))('MessageStore — %s', (_name, makeHarness) => {
  let harness: MessageHarness;
  let messages: MessageStore;
  let world: MessagingWorld;

  const opened = async (viewer: UserId, recipient: UserId): Promise<ConversationId> => {
    const outcome = await messages.open(viewer, recipient, at(0));
    assert(outcome.kind === 'opened', 'conversation attendue');
    return outcome.id;
  };

  const sent = async (id: ConversationId, sender: UserId, body: string, when: Date) => {
    const message = await messages.send(id, sender, aSendMessageInput({ body }), when);
    assert(message, `message « ${body} » refusé`);
    return message;
  };

  beforeEach(async () => {
    harness = await makeHarness();
    messages = harness.messages;
    world = await seedMessaging(harness.groups);
  });

  afterEach(async () => {
    await harness.dispose();
  });

  describe('ouvrir', () => {
    it('crée la conversation de deux co-membres', async () => {
      expect(await messages.open(ana.id, cleo.id, at(0))).toEqual({
        kind: 'opened',
        id: expect.stringMatching(UUID) as unknown,
      });
    });

    it('retrouve la même conversation dans les deux sens', async () => {
      const first = await opened(ana.id, cleo.id);

      const again = await messages.open(ana.id, cleo.id, at(10));
      const reverse = await messages.open(cleo.id, ana.id, at(20));

      expect([again, reverse]).toEqual([
        { kind: 'opened', id: first },
        { kind: 'opened', id: first },
      ]);
    });

    it('converge sur une seule conversation quand les deux participants ouvrent en même temps', async () => {
      const [fromAna, fromCleo] = await Promise.all([
        messages.open(ana.id, cleo.id, at(0)),
        messages.open(cleo.id, ana.id, at(0)),
      ]);

      assert(fromAna.kind === 'opened' && fromCleo.kind === 'opened', 'conversations attendues');
      expect(fromCleo.id).toBe(fromAna.id);
    });

    it.each([
      ['soi-même', ana.id],
      ['un compte inconnu', UserIdSchema.parse('user-inconnu')],
      ['un compte sans groupe commun', bob.id],
      ['une ancienne co-membre', eve.id],
    ])('refuse d’ouvrir une conversation avec %s', async (_case, recipient) => {
      expect(await messages.open(ana.id, recipient, at(0))).toEqual({ kind: 'unavailable' });
    });

    it('ouvre la conversation refusée dès qu’un groupe est partagé', async () => {
      await messages.open(ana.id, bob.id, at(0));
      await joinGroup(harness.groups, world.jeudi, bob, ana);

      const outcome = await messages.open(ana.id, bob.id, at(10));

      assert(outcome.kind === 'opened', 'conversation attendue');
      expect(await messages.header(outcome.id, ana.id)).toEqual({
        id: outcome.id,
        correspondent: { id: bob.id, name: 'Bob' },
        canWrite: true,
      });
    });

    it('rend la conversation existante à ses participants sans plus aucun groupe commun', async () => {
      const id = await opened(ana.id, cleo.id);
      await leaveGroup(harness.groups, world.martin, cleo);

      expect(await messages.open(cleo.id, ana.id, at(10))).toEqual({ kind: 'opened', id });
    });
  });

  describe('en-tête', () => {
    it('rend à chaque participant son correspondant et le droit d’écrire', async () => {
      const id = await opened(ana.id, cleo.id);

      expect(await messages.header(id, ana.id)).toEqual({
        id,
        correspondent: { id: cleo.id, name: 'Cléo' },
        canWrite: true,
      });
      expect(await messages.header(id, cleo.id)).toEqual({
        id,
        correspondent: { id: ana.id, name: 'Ana' },
        canWrite: true,
      });
    });

    it('reste inscriptible tant qu’un autre groupe est partagé', async () => {
      await joinGroup(harness.groups, world.jeudi, bob, ana);
      await joinGroup(harness.groups, world.jeudi, bob, cleo);
      const id = await opened(ana.id, cleo.id);

      await leaveGroup(harness.groups, world.martin, cleo);

      expect((await messages.header(id, ana.id))?.canWrite).toBe(true);
    });

    it('passe en lecture seule pour les deux participants au départ du dernier groupe commun', async () => {
      const id = await opened(ana.id, cleo.id);

      await leaveGroup(harness.groups, world.martin, cleo);

      expect([
        (await messages.header(id, ana.id))?.canWrite,
        (await messages.header(id, cleo.id))?.canWrite,
      ]).toEqual([false, false]);
    });

    it('redevient inscriptible quand les deux partagent de nouveau un groupe', async () => {
      const id = await opened(ana.id, cleo.id);
      await leaveGroup(harness.groups, world.martin, cleo);

      await joinGroup(harness.groups, world.martin, ana, cleo);

      expect((await messages.header(id, cleo.id))?.canWrite).toBe(true);
    });

    it.each([
      ['à un non-participant', 'bob'],
      ['pour une conversation inconnue', 'inconnue'],
    ] as const)('ne rend rien %s', async (_case, which) => {
      const id = await opened(ana.id, cleo.id);

      const header =
        which === 'bob'
          ? await messages.header(id, bob.id)
          : await messages.header(UNKNOWN_CONVERSATION, ana.id);

      expect(header).toBeNull();
    });
  });

  describe('envoyer', () => {
    it('enregistre le message de l’expéditeur, horodaté à l’instant donné', async () => {
      const id = await opened(ana.id, cleo.id);

      const message = await messages.send(
        id,
        ana.id,
        aSendMessageInput({ body: 'Bonjour Cléo' }),
        at(42),
      );

      expect(message).toEqual({
        id: expect.stringMatching(UUID) as unknown,
        conversationId: id,
        senderId: ana.id,
        body: 'Bonjour Cléo',
        recipeId: null,
        createdAt: '2026-11-16T09:00:42.000Z',
      });
      expect(await messages.page(id, cleo.id, FIRST_PAGE)).toEqual({
        items: [message],
        next: null,
      });
    });

    it('garde l’identifiant de recette cité tel que donné', async () => {
      const id = await opened(ana.id, cleo.id);

      const message = await messages.send(
        id,
        cleo.id,
        aSendMessageInput({ recipeId: 'recette-citee' }),
        at(1),
      );

      expect(message?.recipeId).toBe('recette-citee');
    });

    it('refuse un non-participant sans rien enregistrer', async () => {
      const id = await opened(ana.id, cleo.id);

      expect(await messages.send(id, bob.id, aSendMessageInput(), at(1))).toBeNull();
      expect(await messages.page(id, ana.id, FIRST_PAGE)).toEqual({ items: [], next: null });
    });

    it('refuse une conversation inconnue', async () => {
      expect(
        await messages.send(UNKNOWN_CONVERSATION, ana.id, aSendMessageInput(), at(1)),
      ).toBeNull();
    });

    it('refuse d’écrire en lecture seule, à l’un comme à l’autre, sans rien enregistrer', async () => {
      const id = await opened(ana.id, cleo.id);
      await leaveGroup(harness.groups, world.martin, cleo);

      const fromAna = await messages.send(id, ana.id, aSendMessageInput(), at(1));
      const fromCleo = await messages.send(id, cleo.id, aSendMessageInput(), at(2));

      expect([fromAna, fromCleo]).toEqual([null, null]);
      expect(await messages.page(id, ana.id, FIRST_PAGE)).toEqual({ items: [], next: null });
    });
  });

  describe('page du fil', () => {
    it('rend les messages des deux participants, du plus récent au plus ancien', async () => {
      const id = await opened(ana.id, cleo.id);
      const first = await sent(id, ana.id, 'Salut', at(1));
      const second = await sent(id, cleo.id, 'Coucou', at(2));
      const third = await sent(id, ana.id, 'Ça va ?', at(3));

      expect(await messages.page(id, ana.id, FIRST_PAGE)).toEqual({
        items: [third, second, first],
        next: null,
      });
    });

    it('départage deux messages du même instant par identifiant décroissant', async () => {
      const id = await opened(ana.id, cleo.id);
      const one = await sent(id, ana.id, 'Un', at(5));
      const two = await sent(id, cleo.id, 'Deux', at(5));

      const page = await messages.page(id, cleo.id, FIRST_PAGE);

      expect(page.items.map((message) => message.id)).toEqual([one.id, two.id].sort().reverse());
    });

    it('pagine au curseur sans doublon ni trou, chaque curseur à la position du dernier message rendu', async () => {
      const id = await opened(ana.id, cleo.id);
      const all = [];
      for (let index = 1; index <= 7; index++) {
        all.unshift(
          await sent(id, index % 2 === 0 ? cleo.id : ana.id, `Message ${String(index)}`, at(index)),
        );
      }

      const pages = [];
      let after: { readonly createdAt: string; readonly id: string } | null = null;
      do {
        const page = await messages.page(id, ana.id, { after, limit: 3 });
        pages.push(page);
        after = page.next;
      } while (after !== null && pages.length < 5);

      expect(pages.map((page) => page.items.length)).toEqual([3, 3, 1]);
      expect(pages.flatMap((page) => page.items)).toEqual(all);
      expect(pages.map((page) => page.next)).toEqual([
        { createdAt: all[2]?.createdAt, id: all[2]?.id },
        { createdAt: all[5]?.createdAt, id: all[5]?.id },
        null,
      ]);
    });

    it('ne mêle pas les messages d’une autre conversation', async () => {
      await joinGroup(harness.groups, world.martin, ana, bob);
      const withCleo = await opened(ana.id, cleo.id);
      const withBob = await opened(ana.id, bob.id);
      const toCleo = await sent(withCleo, ana.id, 'Pour Cléo', at(1));
      await sent(withBob, ana.id, 'Pour Bob', at(2));

      expect(await messages.page(withCleo, ana.id, FIRST_PAGE)).toEqual({
        items: [toCleo],
        next: null,
      });
    });

    it.each([
      ['à un non-participant', 'bob'],
      ['pour une conversation inconnue', 'inconnue'],
    ] as const)('rend une page vide %s', async (_case, which) => {
      const id = await opened(ana.id, cleo.id);
      await sent(id, ana.id, 'Secret de famille', at(1));

      const page =
        which === 'bob'
          ? await messages.page(id, bob.id, FIRST_PAGE)
          : await messages.page(UNKNOWN_CONVERSATION, ana.id, FIRST_PAGE);

      expect(page).toEqual({ items: [], next: null });
    });
  });
});
