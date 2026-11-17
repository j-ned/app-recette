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
  conversationListPath,
  conversationReadPath,
  messagesScene,
  type MessagesScene,
  openConversation,
  seedCorrespondences,
  sendMessage,
  unreadMessagesPath,
} from '../testing/messages.js';
import { aTestUser, browserRequest, openSession, type TestSession } from '../testing/session.js';
import { ConversationIdSchema } from './message-store.js';

const T0 = Date.UTC(2026, 10, 16, 9, 0, 30);
const clock: Clock = { now: () => T0 };
const SENT_AT = new Date(T0).toISOString();
const UNKNOWN_CONVERSATION = '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d';
const secondsFromNow = (seconds: number) => new Date(T0 + seconds * 1000);

const ListSchema = z.object({
  items: z.array(z.looseObject({ id: z.string() })),
  nextCursor: z.string().nullable(),
});

const tokenOf = (json: string) => Buffer.from(json, 'utf8').toString('base64url');

const withIp = (init: RequestInit, ip: string): RequestInit => {
  const headers = new Headers(init.headers);
  headers.set('x-forwarded-for', ip);
  return { ...init, headers };
};

describe('Messagerie — mes conversations et les non-lus', () => {
  let scene: MessagesScene;
  let ana: TestSession;
  let cleo: TestSession;
  let bob: TestSession;
  let martin: string;

  /** Messages posés par le store à l'instant voulu : l'horloge des routes est figée. */
  const seedMessage = async (id: string, from: TestSession, body: string, when: Date) => {
    const message = await scene.messages.send(
      ConversationIdSchema.parse(id),
      UserIdSchema.parse(from.userId),
      aSendMessageInput({ body }),
      when,
    );
    assert(message, 'message refusé');
    return message.id;
  };

  const leaveMartin = async (session: TestSession) => {
    const left = await scene.groups.leave(
      GroupIdSchema.parse(martin),
      UserIdSchema.parse(session.userId),
    );
    assert(left.kind === 'left', 'départ refusé');
  };

  const markRead = (session: TestSession, id: string, through: unknown, ip = '203.0.113.10') =>
    session.request(conversationReadPath(id), withIp(jsonRequest('PUT', { through }), ip));

  const unreadOf = async (session: TestSession): Promise<unknown> =>
    (await session.request(unreadMessagesPath)).json();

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

  describe('GET /api/conversations', () => {
    it('rend une liste vide et aucun curseur, sans cache partagé, à qui n’a aucune conversation', async () => {
      const id = await openConversation(ana, cleo.userId);
      await sendMessage(ana, id, 'Secret de famille');

      const res = await bob.request(conversationListPath());

      expect([res.status, mediaTypeOf(res), res.headers.get('cache-control')]).toEqual([
        200,
        'application/json',
        'no-store',
      ]);
      expect(await res.json()).toEqual({ items: [], nextCursor: null });
    });

    it('n’y fait figurer aucune conversation encore sans message', async () => {
      await openConversation(ana, cleo.userId);

      const res = await ana.request(conversationListPath());

      expect(await res.json()).toEqual({ items: [], nextCursor: null });
    });

    it('rend à chaque participant le nom du correspondant, le dernier message et s’il lui reste à lire', async () => {
      const id = await openConversation(ana, cleo.userId);
      await sendMessage(ana, id, 'Tu viens dimanche ?');

      const forAna: unknown = await (await ana.request(conversationListPath())).json();
      const forCleo: unknown = await (await cleo.request(conversationListPath())).json();

      expect(forAna).toEqual({
        items: [
          {
            id,
            correspondentName: 'Cléo',
            lastMessage: { excerpt: 'Tu viens dimanche ?', sentAt: SENT_AT, fromViewer: true },
            unread: false,
          },
        ],
        nextCursor: null,
      });
      expect(forCleo).toEqual({
        items: [
          {
            id,
            correspondentName: 'Ana',
            lastMessage: { excerpt: 'Tu viens dimanche ?', sentAt: SENT_AT, fromViewer: false },
            unread: true,
          },
        ],
        nextCursor: null,
      });
    });

    it.each([
      ['coupé à 120 caractères', 'é'.repeat(130), 'é'.repeat(120)],
      ['aux espaces et retours à la ligne repliés', 'Ligne 1\n\n   Ligne 2', 'Ligne 1 Ligne 2'],
    ])('rend un extrait du dernier message %s', async (_case, body, excerpt) => {
      const id = await openConversation(ana, cleo.userId);
      await sendMessage(ana, id, body);

      const res = await cleo.request(conversationListPath());

      expect(await res.json()).toMatchObject({ items: [{ lastMessage: { excerpt } }] });
    });

    it('place en tête la conversation au message le plus récent', async () => {
      await joinWith(bob, await issueLink(ana, martin));
      const withCleo = await openConversation(ana, cleo.userId);
      const withBob = await openConversation(ana, bob.userId);
      await seedMessage(withCleo, cleo, 'Ancien', secondsFromNow(-30));
      await seedMessage(withBob, bob, 'Moyen', secondsFromNow(-20));
      await seedMessage(withCleo, ana, 'Récent', secondsFromNow(-10));

      const page = ListSchema.parse(await (await ana.request(conversationListPath())).json());

      expect(page.items.map((item) => item.id)).toEqual([withCleo, withBob]);
    });

    it('rend 20 conversations par défaut, puis la suite au curseur, sans curseur à la fin', async () => {
      const seeded = await seedCorrespondences(scene.db, ana.userId, 22, secondsFromNow(-1));

      const first = ListSchema.parse(await (await ana.request(conversationListPath())).json());
      assert(first.nextCursor, 'curseur attendu');
      const rest = ListSchema.parse(
        await (
          await ana.request(conversationListPath(`cursor=${encodeURIComponent(first.nextCursor)}`))
        ).json(),
      );

      expect([first.items.length, rest.items.length, rest.nextCursor]).toEqual([20, 2, null]);
      expect([...first.items, ...rest.items]).toEqual(
        seeded.map(({ conversationId, correspondentName, body, sentAt }) => ({
          id: conversationId,
          correspondentName,
          lastMessage: { excerpt: body, sentAt, fromViewer: false },
          unread: true,
        })),
      );
    });

    it('parcourt la liste par pages de 3 sans doublon ni trou', async () => {
      const seeded = await seedCorrespondences(scene.db, ana.userId, 7, secondsFromNow(-1));

      const sizes: number[] = [];
      const ids: string[] = [];
      let cursor: string | null = null;
      do {
        const query: string =
          cursor === null ? 'limit=3' : `limit=3&cursor=${encodeURIComponent(cursor)}`;
        const page = ListSchema.parse(
          await (await ana.request(conversationListPath(query))).json(),
        );
        sizes.push(page.items.length);
        ids.push(...page.items.map((item) => item.id));
        cursor = page.nextCursor;
      } while (cursor !== null && sizes.length < 5);

      expect(sizes).toEqual([3, 3, 1]);
      expect(ids).toEqual(seeded.map((conversation) => conversation.conversationId));
    });

    it.each([
      ['une limite nulle', 'limit=0'],
      ['une limite de 51', 'limit=51'],
      ['une limite négative', 'limit=-1'],
      ['une limite décimale', 'limit=2.5'],
      ['une limite non numérique', 'limit=dix'],
      ['un curseur hors base64url', 'cursor=pas%20du%20base64'],
      ['un curseur qui n’est pas du JSON', `cursor=${tokenOf('pas du json')}`],
      ['un curseur sans date', `cursor=${tokenOf(JSON.stringify({ id: 'c-1' }))}`],
      ['un curseur vide', 'cursor='],
      ['un curseur de 201 caractères', `cursor=${'a'.repeat(201)}`],
    ])('refuse 400 %s', async (_case, query) => {
      const res = await ana.request(conversationListPath(query));

      expect(await receivedProblem(res)).toEqual(problemResponse(400));
    });

    it('garde une conversation passée en lecture seule, avec ce qui reste à lire', async () => {
      const id = await openConversation(ana, cleo.userId);
      await sendMessage(ana, id, 'À bientôt');
      await leaveMartin(cleo);

      const res = await cleo.request(conversationListPath());

      expect(await res.json()).toEqual({
        items: [
          {
            id,
            correspondentName: 'Ana',
            lastMessage: { excerpt: 'À bientôt', sentAt: SENT_AT, fromViewer: false },
            unread: true,
          },
        ],
        nextCursor: null,
      });
    });
  });

  describe('PUT /api/conversations/:id/read', () => {
    it('marque lus les messages reçus jusqu’à l’instant donné et rend le nouveau compte de toutes les conversations', async () => {
      await joinWith(bob, await issueLink(ana, martin));
      const withAna = await openConversation(cleo, ana.userId);
      const withBob = await openConversation(cleo, bob.userId);
      await seedMessage(withAna, ana, 'Un', secondsFromNow(-20));
      await seedMessage(withAna, ana, 'Deux', secondsFromNow(-10));
      await seedMessage(withBob, bob, 'Trois', secondsFromNow(-5));

      const partial = await markRead(cleo, withAna, secondsFromNow(-15).toISOString());
      const partialBody: unknown = await partial.json();
      const full = await markRead(cleo, withAna, secondsFromNow(-10).toISOString());
      const fullBody: unknown = await full.json();
      const list = ListSchema.parse(await (await cleo.request(conversationListPath())).json());

      expect([partial.status, mediaTypeOf(partial)]).toEqual([200, 'application/json']);
      expect([partialBody, full.status, fullBody]).toEqual([
        { count: 2, more: false },
        200,
        { count: 1, more: false },
      ]);
      expect(list.items).toMatchObject([
        { id: withBob, unread: true },
        { id: withAna, unread: false },
      ]);
    });

    it('ramène à l’heure du serveur une marque de lecture future', async () => {
      const id = await openConversation(cleo, ana.userId);
      await seedMessage(id, ana, 'Envoyé maintenant', secondsFromNow(0));
      await seedMessage(id, ana, 'Envoyé dans 5 s', secondsFromNow(5));

      const res = await markRead(cleo, id, secondsFromNow(60).toISOString());

      expect(await res.json()).toEqual({ count: 1, more: false });
    });

    it('ne change pas le compte de l’autre participant', async () => {
      const id = await openConversation(ana, cleo.userId);
      await sendMessage(ana, id, 'De la part d’Ana');
      await sendMessage(cleo, id, 'De la part de Cléo');

      const res = await markRead(cleo, id, SENT_AT);

      expect([await res.json(), await unreadOf(ana)]).toEqual([
        { count: 0, more: false },
        { count: 1, more: false },
      ]);
    });

    it('rend le même compte à une marque répétée et ne recule pas devant une marque plus ancienne', async () => {
      const id = await openConversation(cleo, ana.userId);
      await seedMessage(id, ana, 'Un', secondsFromNow(-20));
      await seedMessage(id, ana, 'Deux', secondsFromNow(-10));

      const bodies = [];
      for (const through of [SENT_AT, SENT_AT, secondsFromNow(-15).toISOString()]) {
        const res = await markRead(cleo, id, through);
        bodies.push([res.status, await res.json()]);
      }

      expect(bodies).toEqual(Array(3).fill([200, { count: 0, more: false }]));
    });

    it('marque lue une conversation en lecture seule', async () => {
      const id = await openConversation(ana, cleo.userId);
      await sendMessage(ana, id, 'À bientôt');
      await leaveMartin(cleo);

      const res = await markRead(cleo, id, SENT_AT);

      expect([res.status, await res.json()]).toEqual([200, { count: 0, more: false }]);
    });

    it('répond la même 404 pour une conversation inconnue, celle d’autrui et un identifiant mal formé', async () => {
      const id = await openConversation(ana, cleo.userId);
      await sendMessage(ana, id, 'Secret de famille');

      const responses = [
        await markRead(ana, UNKNOWN_CONVERSATION, SENT_AT),
        await markRead(bob, id, SENT_AT),
        await markRead(ana, 'pas-un-uuid', SENT_AT),
      ];
      const bodies = await Promise.all(responses.map((res) => res.text()));

      expect(responses.map((res) => [res.status, mediaTypeOf(res)])).toEqual(
        Array(3).fill([404, 'application/problem+json']),
      );
      expect(new Set(bodies).size).toBe(1);
      expect(bodies.join()).not.toMatch(/Secret de famille|Cléo/);
      expect(await unreadOf(cleo)).toEqual({ count: 1, more: false });
    });

    it.each([
      ['sans instant', {}],
      ['avec un instant qui n’est pas une date', { through: 'hier' }],
      ['avec une date sans heure', { through: '2026-11-16' }],
      ['avec un instant non textuel', { through: T0 }],
    ])('refuse 400 une marque %s', async (_case, body) => {
      const id = await openConversation(ana, cleo.userId);

      const res = await ana.request(conversationReadPath(id), jsonRequest('PUT', body));

      expect(await receivedProblem(res)).toEqual(problemResponse(400));
    });

    it('consomme le budget d’écriture de 60 par minute et par IP, partagé avec les autres écritures', async () => {
      const id = await openConversation(ana, cleo.userId);
      const otherWrite = await ana.request(
        '/api/me/favorites/recette-inconnue',
        withIp({ method: 'DELETE' }, '203.0.113.7'),
      );
      const statuses = [];
      for (let index = 0; index < 59; index++) {
        statuses.push((await markRead(ana, id, SENT_AT, '203.0.113.7')).status);
      }

      const blocked = await markRead(ana, id, SENT_AT, '203.0.113.7');
      const otherIp = await markRead(ana, id, SENT_AT, '198.51.100.9');

      expect(otherWrite.status).toBe(204);
      expect(statuses).toEqual(Array<number>(59).fill(200));
      expect(blocked.headers.get('ratelimit-limit')).toBe('60');
      expect(await receivedProblem(blocked)).toEqual(problemResponse(429));
      expect(otherIp.status).toBe(200);
    });
  });

  describe('GET /api/messages/unread', () => {
    it('rend un compte nul, sans cache partagé, à qui n’a reçu aucun message', async () => {
      const res = await ana.request(unreadMessagesPath);

      expect([res.status, mediaTypeOf(res), res.headers.get('cache-control')]).toEqual([
        200,
        'application/json',
        'no-store',
      ]);
      expect(await res.json()).toEqual({ count: 0, more: false });
    });

    it('compte les messages reçus et jamais les siens', async () => {
      const id = await openConversation(ana, cleo.userId);
      await sendMessage(ana, id, 'Un');
      await sendMessage(ana, id, 'Deux');
      await sendMessage(cleo, id, 'Trois');

      expect([await unreadOf(ana), await unreadOf(cleo)]).toEqual([
        { count: 1, more: false },
        { count: 2, more: false },
      ]);
    });

    it('compte les messages reçus d’une conversation en lecture seule', async () => {
      const id = await openConversation(ana, cleo.userId);
      await sendMessage(ana, id, 'À bientôt');
      await leaveMartin(cleo);

      expect(await unreadOf(cleo)).toEqual({ count: 1, more: false });
    });

    it('plafonne le compte à 99 et signale qu’il y en a davantage', async () => {
      const id = await openConversation(ana, cleo.userId);
      for (let index = 1; index <= 100; index++) {
        await seedMessage(id, ana, `n°${String(index)}`, secondsFromNow(-index));
      }

      expect(await unreadOf(cleo)).toEqual({ count: 99, more: true });
    });
  });

  describe('accès', () => {
    it.each([
      ['GET', () => conversationListPath(), undefined],
      ['PUT', (id: string) => conversationReadPath(id), { through: SENT_AT }],
      ['GET', () => unreadMessagesPath, undefined],
    ] as const)('refuse 401 %s sans session', async (method, path, body) => {
      const id = await openConversation(ana, cleo.userId);

      const res = await scene.app.request(
        path(id),
        browserRequest(body === undefined ? { method } : jsonRequest(method, body)),
      );

      expect(await receivedProblem(res)).toEqual(problemResponse(401));
    });
  });
});
