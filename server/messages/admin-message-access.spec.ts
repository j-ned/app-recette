import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Clock } from '../rate-limit.js';
import { openAdminSession } from '../testing/admin.js';
import { aCreateGroupInput } from '../testing/group-builder.js';
import { createGroup, issueLink, joinWith } from '../testing/groups.js';
import {
  messagesScene,
  type MessagesScene,
  openConversation,
  sendMessage,
} from '../testing/messages.js';
import { aTestUser, openSession, type TestSession } from '../testing/session.js';

const T0 = Date.UTC(2026, 10, 16, 9, 0, 30);
const clock: Clock = { now: () => T0 };
const SECRET_TO_ADMIN = 'Le code du portail est 4471';
const SECRET_FROM_ADMIN = 'La clé est sous le pot de basilic';

describe('Administration — aucun accès aux messages privés', () => {
  let scene: MessagesScene;
  let admin: TestSession;
  let cleo: TestSession;

  const adminRoutes = () =>
    scene.app.routes.filter(
      (route) => route.method !== 'ALL' && route.path.startsWith('/api/admin/'),
    );

  beforeEach(async () => {
    scene = await messagesScene(clock);
    admin = await openAdminSession(scene);
    cleo = await openSession(scene, aTestUser({ name: 'Cléo', email: 'cleo@famille.example' }));
    const martin = await createGroup(admin, aCreateGroupInput({ name: 'Famille Martin' }));
    await joinWith(cleo, await issueLink(admin, martin));
    const id = await openConversation(cleo, admin.userId);
    await sendMessage(cleo, id, SECRET_TO_ADMIN);
    await sendMessage(admin, id, SECRET_FROM_ADMIN);
  });

  afterEach(async () => {
    await scene.dispose();
  });

  it('ne déclare aucune route d’administration sur les conversations ou les messages', () => {
    const paths = adminRoutes().map((route) => `${route.method} ${route.path}`);

    expect(paths.length).toBeGreaterThan(0);
    expect(paths.filter((path) => /conversation|message/i.test(path))).toEqual([]);
  });

  it('ne rend le contenu d’aucun message dans les lectures de l’administration, même à un admin participant', async () => {
    const reads = adminRoutes().filter((route) => route.method === 'GET');
    const leaks: string[] = [];
    for (const route of reads) {
      const path = route.path.replace(/:[A-Za-z]+/g, encodeURIComponent(cleo.userId));
      const res = await admin.request(path);
      const text = await res.text();
      if (text.includes(SECRET_TO_ADMIN) || text.includes(SECRET_FROM_ADMIN)) {
        leaks.push(`${route.method} ${route.path}`);
      }
    }

    expect(reads.length).toBeGreaterThan(0);
    expect(leaks).toEqual([]);
  });
});
