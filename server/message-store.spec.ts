import { eq } from 'drizzle-orm';
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { UserIdSchema, type UserId } from './auth/auth-service.js';
import { users } from './db/schema.js';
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
  pgliteMessageHarness,
  type PostgresMessageHarness,
  seedMessaging,
} from './testing/messages.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const T0 = Date.UTC(2026, 10, 16, 9, 0, 0);
const at = (seconds: number) => new Date(T0 + seconds * 1000);
const UNKNOWN_CONVERSATION = ConversationIdSchema.parse('6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d');
const FIRST_PAGE = { after: null, limit: 30 } as const;
const LIST = { after: null, limit: 20 } as const;
const NONE_UNREAD = { count: 0, more: false } as const;
const unread = (count: number, more = false) => ({ count, more });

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

  describe('liste des conversations', () => {
    const coMembersOfAna = async () => {
      await joinGroup(harness.groups, world.martin, ana, bob);
      await joinGroup(harness.groups, world.martin, ana, eve);
    };

    it('ne rend rien, ni suite, sans conversation', async () => {
      expect(await messages.list(ana.id, LIST)).toEqual({ items: [], next: null });
    });

    it('n’y fait figurer aucune conversation encore sans message', async () => {
      await opened(ana.id, cleo.id);

      expect([await messages.list(ana.id, LIST), await messages.list(cleo.id, LIST)]).toEqual([
        { items: [], next: null },
        { items: [], next: null },
      ]);
    });

    it('rend à chaque participant son correspondant, le dernier message et s’il lui reste à lire', async () => {
      const id = await opened(ana.id, cleo.id);
      await sent(id, ana.id, 'Tu viens dimanche ?', at(1));

      const lastMessage = {
        excerpt: 'Tu viens dimanche ?',
        sentAt: '2026-11-16T09:00:01.000Z',
        senderId: ana.id,
      };
      expect(await messages.list(ana.id, LIST)).toEqual({
        items: [{ id, correspondent: { id: cleo.id, name: 'Cléo' }, lastMessage, unread: false }],
        next: null,
      });
      expect(await messages.list(cleo.id, LIST)).toEqual({
        items: [{ id, correspondent: { id: ana.id, name: 'Ana' }, lastMessage, unread: true }],
        next: null,
      });
    });

    it('ordonne par dernier message, le plus récent en tête', async () => {
      await coMembersOfAna();
      const withCleo = await opened(ana.id, cleo.id);
      const withBob = await opened(ana.id, bob.id);
      const withEve = await opened(ana.id, eve.id);
      await sent(withCleo, ana.id, 'Premier', at(1));
      await sent(withBob, bob.id, 'Deuxième', at(2));
      await sent(withEve, ana.id, 'Troisième', at(3));
      await sent(withCleo, cleo.id, 'Relance', at(4));

      const { items } = await messages.list(ana.id, LIST);

      expect(items.map((item) => [item.id, item.lastMessage.excerpt])).toEqual([
        [withCleo, 'Relance'],
        [withEve, 'Troisième'],
        [withBob, 'Deuxième'],
      ]);
    });

    it('départage deux derniers messages du même instant par identifiant de conversation décroissant', async () => {
      await coMembersOfAna();
      const withCleo = await opened(ana.id, cleo.id);
      const withBob = await opened(ana.id, bob.id);
      await sent(withCleo, ana.id, 'Un', at(5));
      await sent(withBob, ana.id, 'Deux', at(5));

      const { items } = await messages.list(ana.id, LIST);

      expect(items.map((item) => item.id)).toEqual([withCleo, withBob].sort().reverse());
    });

    it('pagine au curseur sans doublon ni trou, le curseur à l’instant du dernier message et à l’identifiant de la dernière conversation rendue', async () => {
      await coMembersOfAna();
      const withCleo = await opened(ana.id, cleo.id);
      const withBob = await opened(ana.id, bob.id);
      const withEve = await opened(ana.id, eve.id);
      await sent(withEve, eve.id, 'Ancien', at(1));
      await sent(withBob, ana.id, 'Moyen', at(2));
      await sent(withCleo, cleo.id, 'Récent', at(3));

      const first = await messages.list(ana.id, { after: null, limit: 2 });
      const rest = await messages.list(ana.id, { after: first.next, limit: 2 });

      expect(first.items.map((item) => item.id)).toEqual([withCleo, withBob]);
      expect(first.next).toEqual({ createdAt: '2026-11-16T09:00:02.000Z', id: withBob });
      expect(rest).toEqual({
        items: [
          {
            id: withEve,
            correspondent: { id: eve.id, name: 'Ève' },
            lastMessage: {
              excerpt: 'Ancien',
              sentAt: '2026-11-16T09:00:01.000Z',
              senderId: eve.id,
            },
            unread: true,
          },
        ],
        next: null,
      });
    });

    it('ne rend pas les conversations dont le lecteur n’est pas participant', async () => {
      await joinGroup(harness.groups, world.martin, ana, bob);
      const withCleo = await opened(ana.id, cleo.id);
      const betweenOthers = await opened(cleo.id, bob.id);
      await sent(withCleo, cleo.id, 'Pour Ana', at(1));
      await sent(betweenOthers, bob.id, 'Entre nous', at(2));

      const { items } = await messages.list(ana.id, LIST);

      expect(items.map((item) => item.id)).toEqual([withCleo]);
    });

    it.each([
      ['entier jusqu’à 120 caractères', 'é'.repeat(120), 'é'.repeat(120)],
      ['coupé à 120 caractères', 'é'.repeat(121), 'é'.repeat(120)],
      ['coupé à 120 caractères, pas à 120 unités UTF-16', '😀'.repeat(130), '😀'.repeat(120)],
    ])('rend un extrait du dernier message %s', async (_case, body, excerpt) => {
      const id = await opened(ana.id, cleo.id);
      await sent(id, ana.id, body, at(1));

      const { items } = await messages.list(cleo.id, LIST);

      expect(items.map((item) => item.lastMessage.excerpt)).toEqual([excerpt]);
    });

    it('garde une conversation passée en lecture seule, avec ce qui reste à lire', async () => {
      const id = await opened(ana.id, cleo.id);
      await sent(id, ana.id, 'À bientôt', at(1));
      await leaveGroup(harness.groups, world.martin, cleo);

      const { items } = await messages.list(cleo.id, LIST);

      expect(items.map((item) => [item.id, item.correspondent.name, item.unread])).toEqual([
        [id, 'Ana', true],
      ]);
    });
  });

  describe('marquer lu', () => {
    it('marque lus pour le lecteur les messages reçus jusqu’à l’instant donné inclus', async () => {
      const id = await opened(ana.id, cleo.id);
      await sent(id, cleo.id, 'Un', at(1));
      await sent(id, cleo.id, 'Deux', at(3));

      const marks = [];
      const counts = [];
      for (const through of [new Date(at(1).getTime() - 1), at(1), at(3)]) {
        marks.push(await messages.markRead(id, ana.id, through));
        counts.push(await messages.unreadCount(ana.id));
      }

      expect(marks).toEqual([true, true, true]);
      expect(counts).toEqual([unread(2), unread(1), NONE_UNREAD]);
      expect((await messages.list(ana.id, LIST)).items.map((item) => item.unread)).toEqual([false]);
    });

    it('n’avance jamais en arrière, et compte les messages reçus après la marque', async () => {
      const id = await opened(ana.id, cleo.id);
      await sent(id, cleo.id, 'Un', at(1));
      await sent(id, cleo.id, 'Deux', at(3));
      await messages.markRead(id, ana.id, at(5));

      await messages.markRead(id, ana.id, at(2));
      const afterBackwardMark = await messages.unreadCount(ana.id);
      await sent(id, cleo.id, 'Trois', at(6));

      expect([afterBackwardMark, await messages.unreadCount(ana.id)]).toEqual([
        NONE_UNREAD,
        unread(1),
      ]);
    });

    it('ne marque que pour le lecteur, d’un côté comme de l’autre de la paire', async () => {
      const id = await opened(ana.id, cleo.id);
      await sent(id, ana.id, 'De la part d’Ana', at(1));
      await sent(id, cleo.id, 'De la part de Cléo', at(2));

      await messages.markRead(id, ana.id, at(9));
      const afterAna = [await messages.unreadCount(ana.id), await messages.unreadCount(cleo.id)];
      await messages.markRead(id, cleo.id, at(9));
      const afterCleo = [await messages.unreadCount(ana.id), await messages.unreadCount(cleo.id)];

      expect([afterAna, afterCleo]).toEqual([
        [NONE_UNREAD, unread(1)],
        [NONE_UNREAD, NONE_UNREAD],
      ]);
    });

    it('refuse sans rien marquer un non-participant et une conversation inconnue', async () => {
      const id = await opened(ana.id, cleo.id);
      await sent(id, ana.id, 'Secret de famille', at(1));

      const results = [
        await messages.markRead(id, bob.id, at(9)),
        await messages.markRead(UNKNOWN_CONVERSATION, cleo.id, at(9)),
      ];

      expect(results).toEqual([false, false]);
      expect(await messages.unreadCount(cleo.id)).toEqual(unread(1));
    });

    it('marque lue une conversation en lecture seule', async () => {
      const id = await opened(ana.id, cleo.id);
      await sent(id, ana.id, 'À bientôt', at(1));
      await leaveGroup(harness.groups, world.martin, cleo);

      expect(await messages.markRead(id, cleo.id, at(9))).toBe(true);
      expect(await messages.unreadCount(cleo.id)).toEqual(NONE_UNREAD);
    });
  });

  describe('compte des non-lus', () => {
    it('ne compte rien sans message reçu', async () => {
      await opened(ana.id, cleo.id);

      expect(await messages.unreadCount(ana.id)).toEqual(NONE_UNREAD);
    });

    it('ne compte jamais ses propres messages', async () => {
      const id = await opened(ana.id, cleo.id);
      for (const second of [1, 2, 3]) await sent(id, ana.id, `n°${String(second)}`, at(second));

      expect([await messages.unreadCount(ana.id), await messages.unreadCount(cleo.id)]).toEqual([
        NONE_UNREAD,
        unread(3),
      ]);
    });

    it('additionne les messages reçus de toutes les conversations, d’un côté comme de l’autre de la paire', async () => {
      await joinGroup(harness.groups, world.martin, ana, eve);
      const withAna = await opened(cleo.id, ana.id);
      const withEve = await opened(cleo.id, eve.id);
      await sent(withAna, ana.id, 'Un', at(1));
      await sent(withAna, ana.id, 'Deux', at(2));
      await sent(withEve, eve.id, 'Trois', at(3));

      expect(await messages.unreadCount(cleo.id)).toEqual(unread(3));
    });

    it('compte les messages reçus d’une conversation en lecture seule', async () => {
      const id = await opened(ana.id, cleo.id);
      await sent(id, ana.id, 'Un', at(1));
      await sent(id, ana.id, 'Deux', at(2));
      await leaveGroup(harness.groups, world.martin, cleo);

      expect(await messages.unreadCount(cleo.id)).toEqual(unread(2));
    });

    it('plafonne le compte à 99 et signale à partir de 100 qu’il y en a davantage', async () => {
      const id = await opened(ana.id, cleo.id);
      for (let second = 1; second <= 99; second++) await sent(id, ana.id, 'Coucou', at(second));
      const at99 = await messages.unreadCount(cleo.id);
      await sent(id, ana.id, 'Coucou', at(100));
      const at100 = await messages.unreadCount(cleo.id);
      await sent(id, ana.id, 'Coucou', at(101));
      const at101 = await messages.unreadCount(cleo.id);

      expect([at99, at100, at101]).toEqual([unread(99), unread(99, true), unread(99, true)]);
    });
  });
});

describe('MessageStore — Postgres seul', () => {
  let harness: PostgresMessageHarness;
  let world: MessagingWorld;

  const opened = async (viewer: UserId, recipient: UserId): Promise<ConversationId> => {
    const outcome = await harness.messages.open(viewer, recipient, at(0));
    assert(outcome.kind === 'opened', 'conversation attendue');
    return outcome.id;
  };

  const sent = async (id: ConversationId, sender: UserId, body: string, when: Date) => {
    const message = await harness.messages.send(id, sender, aSendMessageInput({ body }), when);
    assert(message, `message « ${body} » refusé`);
  };

  /** Trois conversations d'Ana, deux messages chacune, des deux côtés de la paire. */
  const seedThreeConversations = async () => {
    await joinGroup(harness.groups, world.martin, ana, bob);
    await joinGroup(harness.groups, world.martin, ana, eve);
    const ids = [];
    let second = 0;
    for (const other of [cleo, bob, eve]) {
      const id = await opened(ana.id, other.id);
      await sent(id, other.id, `Bonjour de ${other.name}`, at((second += 1)));
      await sent(id, ana.id, `Réponse à ${other.name}`, at((second += 1)));
      ids.push(id);
    }
    return ids;
  };

  beforeEach(async () => {
    harness = await pgliteMessageHarness();
    world = await seedMessaging(harness.groups);
  });

  afterEach(async () => {
    await harness.dispose();
  });

  it('lit une page de la liste, correspondants, derniers messages et non-lus compris, en une seule instruction', async () => {
    await seedThreeConversations();
    harness.statements.length = 0;

    const { items } = await harness.messages.list(ana.id, LIST);

    expect(items.map((item) => [item.correspondent.name, item.unread])).toEqual([
      ['Ève', true],
      ['Bob', true],
      ['Cléo', true],
    ]);
    expect(harness.statements).toHaveLength(1);
  });

  it('compte les non-lus en une seule instruction', async () => {
    await seedThreeConversations();
    harness.statements.length = 0;

    expect(await harness.messages.unreadCount(ana.id)).toEqual(unread(3));
    expect(harness.statements).toHaveLength(1);
  });

  it('marque lu en une seule instruction', async () => {
    const [withCleo] = await seedThreeConversations();
    assert(withCleo, 'conversation attendue');
    harness.statements.length = 0;

    expect(await harness.messages.markRead(withCleo, ana.id, at(9))).toBe(true);
    expect(harness.statements).toHaveLength(1);
  });

  it('reflète dans la liste le renommage du correspondant', async () => {
    const id = await opened(ana.id, cleo.id);
    await sent(id, cleo.id, 'Coucou', at(1));

    await harness.db.update(users).set({ name: 'Cléo Martin' }).where(eq(users.id, cleo.id));

    expect(
      (await harness.messages.list(ana.id, LIST)).items.map((item) => item.correspondent),
    ).toEqual([{ id: cleo.id, name: 'Cléo Martin' }]);
  });
});
