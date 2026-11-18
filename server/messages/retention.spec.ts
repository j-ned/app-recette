import { assert, beforeEach, describe, expect, it } from 'vitest';
import type { UserId } from '../auth/auth-service.js';
import { createInMemoryRecipesAndGroups } from '../groups/in-memory-recipes-and-groups.js';
import type { Clock } from '../rate-limit.js';
import { ana, bob, cleo } from '../testing/group-audience.js';
import { aSendMessageInput, joinGroup, seedMessaging } from '../testing/messages.js';
import {
  type ConversationId,
  createInMemoryMessageStore,
  type MessageStore,
} from './message-store.js';
import { runRetention } from './retention.js';

// Loin de l'heure réelle : une purge qui lirait l'horloge système ne trouverait rien à effacer.
const NOW = Date.UTC(2031, 5, 15, 3, 17, 0);
const clock: Clock = { now: () => NOW };
const ONE_YEAR_AGO = Date.UTC(2030, 5, 15, 3, 17, 0);
const ONE_DAY_MS = 86_400_000;
const FIRST_PAGE = { after: null, limit: 30 } as const;

describe('runRetention', () => {
  let messages: MessageStore;

  const openedAt = async (viewer: UserId, recipient: UserId, at: number) => {
    const outcome = await messages.open(viewer, recipient, new Date(at));
    assert(outcome.kind === 'opened', 'conversation attendue');
    return outcome.id;
  };

  const sentAt = async (id: ConversationId, sender: UserId, body: string, at: number) => {
    const message = await messages.send(id, sender, aSendMessageInput({ body }), new Date(at));
    assert(message, `message « ${body} » refusé`);
    return message;
  };

  beforeEach(async () => {
    const { groups } = createInMemoryRecipesAndGroups();
    const world = await seedMessaging(groups);
    await joinGroup(groups, world.martin, ana, bob);
    messages = createInMemoryMessageStore(groups);
  });

  it('efface à l’heure de l’horloge les messages de plus d’un an et les conversations vides de plus d’un jour, et compte ce qu’elle a effacé', async () => {
    const withCleo = await openedAt(ana.id, cleo.id, ONE_YEAR_AGO - ONE_DAY_MS);
    await sentAt(withCleo, ana.id, 'Expiré', ONE_YEAR_AGO - 1);
    const anniversary = await sentAt(withCleo, cleo.id, 'Un an pile', ONE_YEAR_AGO);
    const emptyOld = await openedAt(ana.id, bob.id, NOW - ONE_DAY_MS - 1);
    const emptyRecent = await openedAt(cleo.id, bob.id, NOW - ONE_DAY_MS);

    const report = await runRetention({ store: messages, clock });

    expect(report).toEqual({ messages: 1, conversations: 1 });
    expect(await messages.page(withCleo, ana.id, FIRST_PAGE)).toEqual({
      items: [anniversary],
      next: null,
    });
    expect(await messages.header(emptyOld, ana.id)).toBeNull();
    expect(await messages.header(emptyRecent, cleo.id)).toMatchObject({ id: emptyRecent });
  });

  it('ne rend que des comptes, nuls quand rien n’a expiré', async () => {
    const id = await openedAt(ana.id, cleo.id, NOW - 2 * ONE_DAY_MS);
    await sentAt(id, ana.id, 'Secret de famille', NOW - ONE_DAY_MS);

    const report = await runRetention({ store: messages, clock });

    expect(report).toEqual({ messages: 0, conversations: 0 });
  });
});
