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
  mediaTypeOf,
  problemResponse,
  receivedProblem,
} from '../testing/groups.js';
import {
  conversationListPath,
  conversationMessagePath,
  conversationMessagesPath,
  messagesScene,
  type MessagesScene,
  openConversation,
  sendMessage,
  unreadMessagesPath,
} from '../testing/messages.js';
import { aTestUser, browserRequest, openSession, type TestSession } from '../testing/session.js';

const T0 = Date.UTC(2026, 10, 16, 9, 0, 30);
const clock: Clock = { now: () => T0 };
const SENT_AT = new Date(T0).toISOString();
const UNKNOWN_CONVERSATION = '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d';
const UNKNOWN_MESSAGE = '0b6f7c1d-2e3a-4b5c-9d8e-7f6a5b4c3d2e';

const ThreadSchema = z.object({
  items: z.array(z.looseObject({ id: z.string(), body: z.string() })),
});

const withIp = (init: RequestInit, ip: string): RequestInit => {
  const headers = new Headers(init.headers);
  headers.set('x-forwarded-for', ip);
  return { ...init, headers };
};

describe('DELETE /api/conversations/:id/messages/:messageId — supprimer un message', () => {
  let scene: MessagesScene;
  let ana: TestSession;
  let cleo: TestSession;
  let bob: TestSession;
  let martin: string;

  const remove = (session: TestSession, id: string, messageId: string, ip = '203.0.113.10') =>
    session.request(conversationMessagePath(id, messageId), withIp({ method: 'DELETE' }, ip));

  const bodiesSeenBy = async (session: TestSession, id: string) => {
    const res = await session.request(conversationMessagesPath(id));
    return ThreadSchema.parse(await res.json()).items.map((item) => item.body);
  };

  beforeEach(async () => {
    scene = await messagesScene(clock);
    ana = await openSession(scene);
    cleo = await openSession(scene, aTestUser({ name: 'Cléo', email: 'cleo@famille.example' }));
    bob = await openSession(scene, aTestUser({ name: 'Bob', email: 'bob@famille.example' }));
    martin = await createGroup(ana, aCreateGroupInput({ name: 'Famille Martin' }));
    await joinWith(cleo, await issueLink(ana, martin));
  });

  afterEach(async () => {
    await scene.dispose();
  });

  it('supprime 204 sans corps le message de son auteur, qui disparaît du fil des deux participants', async () => {
    const id = await openConversation(ana, cleo.userId);
    await sendMessage(cleo, id, 'Coucou');
    const oops = await sendMessage(ana, id, 'Oups');

    const res = await remove(ana, id, oops);

    expect([res.status, await res.text()]).toEqual([204, '']);
    expect([await bodiesSeenBy(ana, id), await bodiesSeenBy(cleo, id)]).toEqual([
      ['Coucou'],
      ['Coucou'],
    ]);
  });

  it('laisse l’auteur supprimer son message d’une conversation passée en lecture seule', async () => {
    const id = await openConversation(ana, cleo.userId);
    const farewell = await sendMessage(cleo, id, 'Je quitte le groupe');
    const left = await scene.groups.leave(
      GroupIdSchema.parse(martin),
      UserIdSchema.parse(cleo.userId),
    );
    assert(left.kind === 'left', 'départ refusé');

    const res = await remove(cleo, id, farewell);

    expect(res.status).toBe(204);
    expect(await bodiesSeenBy(ana, id)).toEqual([]);
  });

  it('refuse 403 MESSAGE_AUTHOR_ONLY au correspondant, sans rien supprimer ni rien dire du message', async () => {
    const id = await openConversation(ana, cleo.userId);
    const fromAna = await sendMessage(ana, id, 'Secret de famille');

    const res = await remove(cleo, id, fromAna);
    const text = await res.clone().text();

    expect(await receivedProblem(res)).toEqual(problemResponse(403, 'MESSAGE_AUTHOR_ONLY'));
    expect(text).not.toMatch(/Secret de famille/);
    expect(await bodiesSeenBy(cleo, id)).toEqual(['Secret de famille']);
  });

  it('répond la même 404 pour un message inconnu, d’une autre conversation, une conversation inconnue, d’autrui ou des identifiants mal formés, sans rien supprimer', async () => {
    await joinWith(bob, await issueLink(ana, martin));
    const withCleo = await openConversation(ana, cleo.userId);
    const withBob = await openConversation(ana, bob.userId);
    const between = await openConversation(cleo, bob.userId);
    const toCleo = await sendMessage(ana, withCleo, 'Secret de famille');
    const toBob = await sendMessage(ana, withBob, 'Pour Bob');
    const fromBob = await sendMessage(bob, between, 'Entre nous');

    const responses = [
      await remove(ana, withCleo, UNKNOWN_MESSAGE),
      await remove(ana, withCleo, toBob),
      await remove(ana, UNKNOWN_CONVERSATION, toCleo),
      await remove(ana, between, fromBob),
      await remove(ana, 'pas-un-uuid', toCleo),
      await remove(ana, withCleo, 'pas-un-uuid'),
    ];
    const bodies = await Promise.all(responses.map((res) => res.text()));

    expect(responses.map((res) => [res.status, mediaTypeOf(res)])).toEqual(
      Array(6).fill([404, 'application/problem+json']),
    );
    expect(new Set(bodies).size).toBe(1);
    expect(bodies.join()).not.toMatch(/Secret de famille|Pour Bob|Entre nous|Cléo|Bob/);
    expect([
      await bodiesSeenBy(ana, withCleo),
      await bodiesSeenBy(ana, withBob),
      await bodiesSeenBy(bob, between),
    ]).toEqual([['Secret de famille'], ['Pour Bob'], ['Entre nous']]);
  });

  it('répond 404 à la suppression d’un message déjà supprimé', async () => {
    const id = await openConversation(ana, cleo.userId);
    const oops = await sendMessage(ana, id, 'Oups');
    const first = await remove(ana, id, oops);

    const again = await remove(ana, id, oops);

    expect(first.status).toBe(204);
    expect(await receivedProblem(again)).toEqual(problemResponse(404));
  });

  it('rend au correspondant le message précédent dans sa liste et un non-lu de moins', async () => {
    const id = await openConversation(ana, cleo.userId);
    await sendMessage(ana, id, 'Un');
    const second = await sendMessage(ana, id, 'Deux');

    await remove(ana, id, second);

    expect(await (await cleo.request(conversationListPath())).json()).toEqual({
      items: [
        {
          id,
          correspondentName: 'Ana',
          lastMessage: { excerpt: 'Un', sentAt: SENT_AT, fromViewer: false },
          unread: true,
        },
      ],
      nextCursor: null,
    });
    expect(await (await cleo.request(unreadMessagesPath)).json()).toEqual({
      count: 1,
      more: false,
    });
  });

  it('retire la conversation de la liste des deux participants quand son seul message est supprimé', async () => {
    const id = await openConversation(ana, cleo.userId);
    const only = await sendMessage(ana, id, 'Seul message');

    await remove(ana, id, only);

    const lists = [
      await (await ana.request(conversationListPath())).json(),
      await (await cleo.request(conversationListPath())).json(),
    ];
    expect(lists).toEqual(Array(2).fill({ items: [], nextCursor: null }));
    expect(await (await cleo.request(unreadMessagesPath)).json()).toEqual({
      count: 0,
      more: false,
    });
  });

  it('refuse 401 sans session, sans rien supprimer', async () => {
    const id = await openConversation(ana, cleo.userId);
    const message = await sendMessage(ana, id, 'Bonjour');

    const res = await scene.app.request(
      conversationMessagePath(id, message),
      browserRequest({ method: 'DELETE' }),
    );

    expect(await receivedProblem(res)).toEqual(problemResponse(401));
    expect(await bodiesSeenBy(cleo, id)).toEqual(['Bonjour']);
  });

  it('consomme le budget d’écriture de 60 par minute et par IP, partagé avec les autres écritures', async () => {
    const id = await openConversation(ana, cleo.userId);
    const message = await sendMessage(ana, id, 'Bonjour');
    const otherWrite = await ana.request(
      '/api/me/favorites/recette-inconnue',
      withIp({ method: 'DELETE' }, '203.0.113.7'),
    );
    const removed = await remove(ana, id, message, '203.0.113.7');
    const statuses = [];
    for (let index = 0; index < 58; index++) {
      statuses.push((await remove(ana, id, UNKNOWN_MESSAGE, '203.0.113.7')).status);
    }

    const blocked = await remove(ana, id, UNKNOWN_MESSAGE, '203.0.113.7');
    const otherIp = await remove(ana, id, UNKNOWN_MESSAGE, '198.51.100.9');

    expect([otherWrite.status, removed.status]).toEqual([204, 204]);
    expect(statuses).toEqual(Array<number>(58).fill(404));
    expect(blocked.headers.get('ratelimit-limit')).toBe('60');
    expect(await receivedProblem(blocked)).toEqual(problemResponse(429));
    expect(otherIp.status).toBe(404);
  });
});
