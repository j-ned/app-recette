import { sql } from 'drizzle-orm';
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { UserIdSchema } from '../auth/auth-service.js';
import { GroupIdSchema } from '../groups/group-store.js';
import type { Clock } from '../rate-limit.js';
import { aCreateGroupInput } from '../testing/group-builder.js';
import {
  createGroup,
  issueLink,
  joinWith,
  jsonRequest,
  mediaTypeOf,
  problemResponse,
  receivedProblem,
} from '../testing/groups.js';
import {
  aSendMessageInput,
  conversationMessagesPath,
  conversationsPath,
  messagesScene,
  type MessagesScene,
  openConversation,
  sendMessage,
} from '../testing/messages.js';
import { aTestUser, browserRequest, openSession, type TestSession } from '../testing/session.js';
import { ConversationIdSchema } from './message-store.js';

const T0 = Date.UTC(2026, 10, 16, 9, 0, 30);
const clock: Clock = { now: () => T0 };
const SENT_AT = new Date(T0).toISOString();
const UNKNOWN_CONVERSATION = '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const ThreadSchema = z.object({
  items: z.array(z.looseObject({ id: z.string() })),
  nextCursor: z.string().nullable(),
});

const tokenOf = (json: string) => Buffer.from(json, 'utf8').toString('base64url');

const withIp = (init: RequestInit, ip: string): RequestInit => {
  const headers = new Headers(init.headers);
  headers.set('x-forwarded-for', ip);
  return { ...init, headers };
};

describe('Messagerie — écrire et relire une conversation', () => {
  let scene: MessagesScene;
  let ana: TestSession;
  let cleo: TestSession;
  let bob: TestSession;
  let martin: string;

  const countOf = async (table: 'conversations' | 'messages') => {
    const result = await scene.db.execute(
      table === 'conversations'
        ? sql`SELECT count(*)::int AS n FROM conversations`
        : sql`SELECT count(*)::int AS n FROM messages`,
    );
    return z.object({ rows: z.tuple([z.object({ n: z.number() })]) }).parse(result).rows[0].n;
  };

  /** Messages posés par le store, à des instants distincts : la page en dépend, pas le débit. */
  const seedMessages = async (id: string, count: number) => {
    const seeded: { id: string; body: string; sentAt: string }[] = [];
    for (let index = 1; index <= count; index++) {
      const message = await scene.messages.send(
        ConversationIdSchema.parse(id),
        UserIdSchema.parse(index % 2 === 0 ? cleo.userId : ana.userId),
        aSendMessageInput({ body: `Message ${String(index)}` }),
        new Date(T0 - (count - index + 1) * 1000),
      );
      assert(message, 'message refusé');
      seeded.unshift({ id: message.id, body: message.body, sentAt: message.createdAt });
    }
    return seeded;
  };

  const leaveMartin = async (session: TestSession) => {
    const left = await scene.groups.leave(
      GroupIdSchema.parse(martin),
      UserIdSchema.parse(session.userId),
    );
    assert(left.kind === 'left', 'départ refusé');
  };

  const post = (session: TestSession, path: string, body: unknown, ip = '203.0.113.10') =>
    session.request(path, withIp(jsonRequest('POST', body), ip));

  beforeEach(async () => {
    scene = await messagesScene(clock);
    ana = await openSession(scene);
    cleo = await openSession(scene, aTestUser({ name: 'Cléo', email: 'cleo@famille.example' }));
    bob = await openSession(scene, aTestUser({ name: 'Bob', email: 'bob@famille.example' }));
    martin = await createGroup(ana, aCreateGroupInput({ name: 'Famille Martin' }));
    await joinWith(cleo, await issueLink(ana, martin));
    await createGroup(bob, aCreateGroupInput({ name: 'Amis du jeudi' }));
  });

  afterEach(async () => {
    await scene.dispose();
  });

  describe('POST /api/conversations', () => {
    it('ouvre une conversation avec un co-membre et rend son identifiant', async () => {
      const res = await post(ana, conversationsPath, { recipientId: cleo.userId });

      expect([res.status, mediaTypeOf(res)]).toEqual([200, 'application/json']);
      expect(await res.json()).toEqual({ id: expect.stringMatching(UUID) as unknown });
    });

    it('rend la même conversation à une seconde ouverture, dans un sens comme dans l’autre', async () => {
      const first = await openConversation(ana, cleo.userId);

      const again = await openConversation(ana, cleo.userId);
      const reverse = await openConversation(cleo, ana.userId);

      expect([again, reverse]).toEqual([first, first]);
      expect(await countOf('conversations')).toBe(1);
    });

    it('refuse par une même réponse un compte inconnu, soi-même et un compte sans groupe commun, sans rien créer', async () => {
      const responses = [
        await post(ana, conversationsPath, { recipientId: 'user-inconnu' }),
        await post(ana, conversationsPath, { recipientId: ana.userId }),
        await post(ana, conversationsPath, { recipientId: bob.userId }),
      ];
      const bodies = await Promise.all(responses.map((res) => res.text()));

      expect(responses.map((res) => [res.status, mediaTypeOf(res)])).toEqual(
        Array(3).fill([422, 'application/problem+json']),
      );
      expect(new Set(bodies).size).toBe(1);
      expect(JSON.parse(bodies[0] ?? '')).toMatchObject({
        type: 'about:blank',
        status: 422,
        code: 'RECIPIENT_UNAVAILABLE',
      });
      expect(bodies[0]).not.toContain('Bob');
      expect(await countOf('conversations')).toBe(0);
    });

    it('refuse une ancienne co-membre comme une inconnue', async () => {
      await leaveMartin(cleo);

      const res = await post(ana, conversationsPath, { recipientId: cleo.userId });

      expect(await receivedProblem(res)).toEqual(problemResponse(422, 'RECIPIENT_UNAVAILABLE'));
    });

    it.each([
      ['sans destinataire', {}],
      ['avec un destinataire vide', { recipientId: '' }],
      ['avec un destinataire de 129 caractères', { recipientId: 'u'.repeat(129) }],
      ['avec un destinataire non textuel', { recipientId: 42 }],
    ])('refuse 400 une ouverture %s', async (_case, body) => {
      const res = await post(ana, conversationsPath, body);

      expect(await receivedProblem(res)).toEqual(problemResponse(400));
    });
  });

  describe('GET /api/conversations/:id/messages', () => {
    it('rend à un participant l’en-tête, un fil vide et aucun curseur, sans cache partagé', async () => {
      const id = await openConversation(ana, cleo.userId);

      const res = await ana.request(conversationMessagesPath(id));

      expect([res.status, mediaTypeOf(res), res.headers.get('cache-control')]).toEqual([
        200,
        'application/json',
        'no-store',
      ]);
      expect(await res.json()).toEqual({
        conversation: { id, correspondentName: 'Cléo', canWrite: true },
        items: [],
        recipes: [],
        nextCursor: null,
      });
    });

    it('rend les messages du plus récent au plus ancien, chacun marqué selon le lecteur', async () => {
      const id = await openConversation(ana, cleo.userId);
      const fromAna = await sendMessage(ana, id, 'Tu viens dimanche ?');
      const fromCleo = await sendMessage(cleo, id, 'Oui, j’apporte le dessert.');

      const forCleo = await cleo.request(conversationMessagesPath(id));

      const sorted = [
        {
          id: fromAna,
          body: 'Tu viens dimanche ?',
          sentAt: SENT_AT,
          fromViewer: false,
          citation: null,
        },
        {
          id: fromCleo,
          body: 'Oui, j’apporte le dessert.',
          sentAt: SENT_AT,
          fromViewer: true,
          citation: null,
        },
      ].sort((a, b) => (a.id < b.id ? 1 : -1));
      expect(await forCleo.json()).toEqual({
        conversation: { id, correspondentName: 'Ana', canWrite: true },
        items: sorted,
        recipes: [],
        nextCursor: null,
      });
    });

    it('rend 30 messages par défaut, puis la suite au curseur, sans curseur à la fin', async () => {
      const id = await openConversation(ana, cleo.userId);
      const seeded = await seedMessages(id, 32);

      const first = ThreadSchema.parse(
        await (await ana.request(conversationMessagesPath(id))).json(),
      );
      assert(first.nextCursor, 'curseur attendu');
      const rest = ThreadSchema.parse(
        await (
          await ana.request(
            conversationMessagesPath(id, `cursor=${encodeURIComponent(first.nextCursor)}`),
          )
        ).json(),
      );

      expect([first.items.length, rest.items.length, rest.nextCursor]).toEqual([30, 2, null]);
      expect([...first.items, ...rest.items]).toEqual(
        seeded.map((message, index) => ({
          ...message,
          fromViewer: (32 - index) % 2 === 1,
          citation: null,
        })),
      );
    });

    it('parcourt le fil par pages de 3 sans doublon ni trou', async () => {
      const id = await openConversation(ana, cleo.userId);
      const seeded = await seedMessages(id, 7);

      const sizes: number[] = [];
      const ids: string[] = [];
      let cursor: string | null = null;
      do {
        const query: string =
          cursor === null ? 'limit=3' : `limit=3&cursor=${encodeURIComponent(cursor)}`;
        const page = ThreadSchema.parse(
          await (await ana.request(conversationMessagesPath(id, query))).json(),
        );
        sizes.push(page.items.length);
        ids.push(...page.items.map((item) => item.id));
        cursor = page.nextCursor;
      } while (cursor !== null && sizes.length < 5);

      expect(sizes).toEqual([3, 3, 1]);
      expect(ids).toEqual(seeded.map((message) => message.id));
    });

    it.each([
      ['une limite nulle', 'limit=0'],
      ['une limite de 51', 'limit=51'],
      ['une limite négative', 'limit=-1'],
      ['une limite décimale', 'limit=2.5'],
      ['une limite non numérique', 'limit=dix'],
      ['un curseur hors base64url', 'cursor=pas%20du%20base64'],
      ['un curseur qui n’est pas du JSON', `cursor=${tokenOf('pas du json')}`],
      ['un curseur sans date', `cursor=${tokenOf(JSON.stringify({ id: 'm-1' }))}`],
      ['un curseur vide', 'cursor='],
      ['un curseur de 201 caractères', `cursor=${'a'.repeat(201)}`],
    ])('refuse 400 %s', async (_case, query) => {
      const id = await openConversation(ana, cleo.userId);

      const res = await ana.request(conversationMessagesPath(id, query));

      expect(await receivedProblem(res)).toEqual(problemResponse(400));
    });

    it('garde la conversation lisible en lecture seule quand plus aucun groupe n’est partagé', async () => {
      const id = await openConversation(ana, cleo.userId);
      const message = await sendMessage(ana, id, 'À bientôt');
      await leaveMartin(cleo);

      const res = await cleo.request(conversationMessagesPath(id));

      expect(await res.json()).toEqual({
        conversation: { id, correspondentName: 'Ana', canWrite: false },
        items: [
          { id: message, body: 'À bientôt', sentAt: SENT_AT, fromViewer: false, citation: null },
        ],
        recipes: [],
        nextCursor: null,
      });
    });

    it('répond la même 404 pour une conversation inconnue, celle d’autrui et un identifiant mal formé', async () => {
      const id = await openConversation(ana, cleo.userId);
      await sendMessage(ana, id, 'Secret de famille');

      const responses = [
        await ana.request(conversationMessagesPath(UNKNOWN_CONVERSATION)),
        await bob.request(conversationMessagesPath(id)),
        await ana.request(conversationMessagesPath('pas-un-uuid')),
      ];
      const bodies = await Promise.all(responses.map((res) => res.text()));

      expect(responses.map((res) => [res.status, mediaTypeOf(res)])).toEqual(
        Array(3).fill([404, 'application/problem+json']),
      );
      expect(new Set(bodies).size).toBe(1);
      expect(bodies.join()).not.toMatch(/Secret de famille|Cléo/);
    });
  });

  describe('POST /api/conversations/:id/messages', () => {
    it('publie le message de la session, nettoyé de ses espaces, et le rend au correspondant', async () => {
      const id = await openConversation(ana, cleo.userId);

      const res = await post(ana, conversationMessagesPath(id), {
        body: '  Ligne 1\nLigne 2  ',
        senderId: bob.userId,
      });
      const body: unknown = await res.json();
      const forCleo = await cleo.request(conversationMessagesPath(id));

      expect([res.status, mediaTypeOf(res)]).toEqual([201, 'application/json']);
      expect(body).toEqual({
        item: {
          id: expect.stringMatching(UUID) as unknown,
          body: 'Ligne 1\nLigne 2',
          sentAt: SENT_AT,
          fromViewer: true,
          citation: null,
        },
        recipes: [],
      });
      expect(await forCleo.json()).toMatchObject({
        items: [{ body: 'Ligne 1\nLigne 2', fromViewer: false }],
      });
    });

    it('accepte un message de 1 000 caractères', async () => {
      const id = await openConversation(ana, cleo.userId);

      const res = await post(ana, conversationMessagesPath(id), { body: 'é'.repeat(1000) });

      expect(res.status).toBe(201);
    });

    it.each([
      ['vide', { body: '' }],
      ['fait d’espaces seuls', { body: '   \n ' }],
      ['de 1 001 caractères', { body: 'é'.repeat(1001) }],
      ['de 501 émojis (1 002 unités UTF-16)', { body: '😀'.repeat(501) }],
      ['contenant un caractère NUL', { body: 'Bon\u0000jour' }],
      ['sans texte', {}],
    ])('refuse 400 un message %s, sans rien enregistrer', async (_case, body) => {
      const id = await openConversation(ana, cleo.userId);

      const res = await post(ana, conversationMessagesPath(id), body);

      expect(await receivedProblem(res)).toEqual(problemResponse(400));
      expect(await countOf('messages')).toBe(0);
    });

    it('refuse 409 d’écrire en lecture seule, sans rien enregistrer', async () => {
      const id = await openConversation(ana, cleo.userId);
      await leaveMartin(cleo);

      const res = await post(ana, conversationMessagesPath(id), { body: 'Tu es là ?' });

      expect(await receivedProblem(res)).toEqual(problemResponse(409, 'CONVERSATION_READ_ONLY'));
      expect(await countOf('messages')).toBe(0);
    });

    it('permet de nouveau d’écrire quand un groupe est de nouveau partagé', async () => {
      const id = await openConversation(ana, cleo.userId);
      await leaveMartin(cleo);
      await joinWith(cleo, await issueLink(ana, martin));

      const res = await post(cleo, conversationMessagesPath(id), { body: 'Me revoilà' });

      expect(res.status).toBe(201);
    });

    it('répond la même 404 pour une conversation inconnue, celle d’autrui et un identifiant mal formé, sans rien enregistrer', async () => {
      const id = await openConversation(ana, cleo.userId);

      const responses = [
        await post(ana, conversationMessagesPath(UNKNOWN_CONVERSATION), { body: 'Allô' }),
        await post(bob, conversationMessagesPath(id), { body: 'Allô' }),
        await post(ana, conversationMessagesPath('pas-un-uuid'), { body: 'Allô' }),
      ];
      const bodies = await Promise.all(responses.map((res) => res.text()));

      expect(responses.map((res) => [res.status, mediaTypeOf(res)])).toEqual(
        Array(3).fill([404, 'application/problem+json']),
      );
      expect(new Set(bodies).size).toBe(1);
      expect(await countOf('messages')).toBe(0);
    });
  });

  describe('accès', () => {
    it.each([
      ['POST', () => conversationsPath, { recipientId: 'user-cleo' }],
      ['GET', (id: string) => conversationMessagesPath(id), undefined],
      ['POST', (id: string) => conversationMessagesPath(id), { body: 'Bonjour' }],
    ] as const)('refuse 401 %s sans session', async (method, path, body) => {
      const id = await openConversation(ana, cleo.userId);

      const res = await scene.app.request(
        path(id),
        browserRequest(body === undefined ? { method } : jsonRequest(method, body)),
      );

      expect(await receivedProblem(res)).toEqual(problemResponse(401));
    });
  });

  describe('limite de débit', () => {
    it('partage le budget de 30 par minute et par IP entre ouverture et envoi : 30 ouvertures puis un envoi → 429', async () => {
      const id = await openConversation(ana, cleo.userId);
      const statuses = [];
      for (let index = 0; index < 30; index++) {
        statuses.push(
          (await post(ana, conversationsPath, { recipientId: cleo.userId }, '203.0.113.7')).status,
        );
      }

      const blocked = await post(ana, conversationMessagesPath(id), { body: 'Hop' }, '203.0.113.7');
      const otherIp = await post(
        ana,
        conversationMessagesPath(id),
        { body: 'Hop' },
        '198.51.100.9',
      );
      const reading = await ana.request(conversationMessagesPath(id), withIp({}, '203.0.113.7'));

      expect(statuses).toEqual(Array<number>(30).fill(200));
      expect(blocked.headers.get('ratelimit-limit')).toBe('30');
      expect(blocked.headers.get('retry-after')).toBe('30');
      expect(await receivedProblem(blocked)).toEqual(problemResponse(429));
      expect([otherIp.status, reading.status]).toEqual([201, 200]);
    });

    it('compte chaque envoi dans ce budget : 30 envois puis une ouverture → 429', async () => {
      const id = await openConversation(ana, cleo.userId);
      const statuses = [];
      for (let index = 0; index < 30; index++) {
        statuses.push(
          (
            await post(
              ana,
              conversationMessagesPath(id),
              { body: `n°${String(index)}` },
              '203.0.113.8',
            )
          ).status,
        );
      }

      const blocked = await post(
        ana,
        conversationsPath,
        { recipientId: cleo.userId },
        '203.0.113.8',
      );

      expect(statuses).toEqual(Array<number>(30).fill(201));
      expect(await receivedProblem(blocked)).toEqual(problemResponse(429));
    });
  });
});
