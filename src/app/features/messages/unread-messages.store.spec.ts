import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PendingTasks } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NotificationStore } from '../../core/notifications/notification-store';
import { shownNotices } from '../../core/notifications/testing/shown-notices';
import { AuthGateway } from '../auth/domain/auth.gateway';
import { HttpAuthGateway } from '../auth/infra/http-auth.gateway';
import { SessionStore } from '../auth/session.store';
import { type Reply, GET_SESSION, networkFailure, refuse } from '../auth/testing/auth-page.harness';
import { aSessionBody } from '../auth/testing/session-body.builder';
import { UnreadMessagesGateway } from './domain/unread-messages.gateway';
import { HttpUnreadMessagesGateway } from './infra/http-unread-messages.gateway';
import { anUnreadCount, isUnreadMessagesRead } from './testing/messages-http';
import { UnreadMessagesStore } from './unread-messages.store';

const TEN_MINUTES = 600_000;
const ONE_MINUTE = 60_000;

const serverDown = refuse(500, { type: 'about:blank', title: 'Erreur interne', status: 500 });

describe('UnreadMessagesStore', () => {
  let httpMock: HttpTestingController;
  let visibility: DocumentVisibilityState;

  const drain = async (): Promise<void> => {
    await vi.advanceTimersByTimeAsync(0);
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(0);
  };

  const unreadReads = async () => {
    await drain();
    return httpMock.match(isUnreadMessagesRead);
  };

  const elapse = async (ms: number): Promise<void> => {
    await vi.advanceTimersByTimeAsync(ms);
    await drain();
  };

  const showTab = async (state: DocumentVisibilityState): Promise<void> => {
    visibility = state;
    document.dispatchEvent(new Event('visibilitychange'));
    await drain();
  };

  const start = async (sessionBody: object | null = aSessionBody()) => {
    const store = TestBed.inject(UnreadMessagesStore);
    httpMock = TestBed.inject(HttpTestingController);
    httpMock.expectOne(GET_SESSION).flush(sessionBody);
    await drain();
    return store;
  };

  const startWith = async (count: number, more = false) => {
    const store = await start();
    const [first, ...others] = await unreadReads();
    if (first === undefined || others.length > 0) {
      throw new Error('une seule lecture des non-lus attendue au démarrage');
    }
    first.flush(anUnreadCount(count, more));
    await drain();
    return store;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-17T09:00:30.000Z'));
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthGateway, useClass: HttpAuthGateway },
        { provide: UnreadMessagesGateway, useClass: HttpUnreadMessagesGateway },
      ],
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('au démarrage', () => {
    it('lit le compte une fois au démarrage d’une session connectée et en tire la pastille', async () => {
      const store = await start();
      const reads = await unreadReads();
      reads[0]?.flush(anUnreadCount(3));
      await drain();

      expect(reads).toHaveLength(1);
      expect(reads[0]?.request.urlWithParams).toBe('/api/messages/unread');
      expect(store.count()).toEqual({ count: 3, more: false });
      expect(store.badge()).toEqual({ text: '3', label: ', 3 messages non lus' });
    });

    it('n’a ni compte ni pastille tant que la première lecture n’a pas répondu', async () => {
      const store = await start();
      const reads = await unreadReads();

      expect(reads).toHaveLength(1);
      expect(store.count()).toBeNull();
      expect(store.badge()).toBeNull();
    });

    it('ne lit rien sans session, ni à l’échéance ni au retour sur l’onglet', async () => {
      const store = await start(null);

      await elapse(TEN_MINUTES);
      await showTab('hidden');
      await elapse(ONE_MINUTE);
      await showTab('visible');

      expect(await unreadReads()).toEqual([]);
      expect(store.count()).toBeNull();
      expect(store.badge()).toBeNull();
    });

    it('lit le compte dès que la personne se connecte', async () => {
      const store = await start(null);
      const session = TestBed.inject(SessionStore);

      const refreshed = session.refresh();
      httpMock.expectOne(GET_SESSION).flush(aSessionBody());
      await refreshed;
      const reads = await unreadReads();
      reads[0]?.flush(anUnreadCount(2));
      await drain();

      expect(reads).toHaveLength(1);
      expect(store.count()).toEqual({ count: 2, more: false });
    });
  });

  describe('relecture périodique', () => {
    it('relit toutes les 10 minutes quand l’onglet est visible, pas avant', async () => {
      const store = await startWith(3);

      await elapse(TEN_MINUTES - 1);
      const beforeDeadline = await unreadReads();
      await elapse(1);
      const atDeadline = await unreadReads();
      atDeadline[0]?.flush(anUnreadCount(5));
      await drain();
      const afterRead = store.count();
      await elapse(TEN_MINUTES);
      const nextDeadline = await unreadReads();

      expect(beforeDeadline).toEqual([]);
      expect(atDeadline).toHaveLength(1);
      expect(afterRead).toEqual({ count: 5, more: false });
      expect(nextDeadline).toHaveLength(1);
    });

    it('ne relit pas à l’échéance quand l’onglet est caché', async () => {
      await startWith(3);
      await showTab('hidden');

      await elapse(TEN_MINUTES);

      expect(await unreadReads()).toEqual([]);
    });
  });

  describe('retour sur l’onglet', () => {
    it('relit au retour sur l’onglet une minute après la dernière lecture, pas avant', async () => {
      await startWith(3);

      await showTab('hidden');
      await elapse(ONE_MINUTE - 1);
      await showTab('visible');
      const tooSoon = await unreadReads();
      await showTab('hidden');
      await elapse(1);
      await showTab('visible');
      const afterOneMinute = await unreadReads();

      expect(tooSoon).toEqual([]);
      expect(afterOneMinute).toHaveLength(1);
    });

    it('ne relit qu’une fois pour deux retours rapprochés', async () => {
      await startWith(3);
      await showTab('hidden');
      await elapse(2 * ONE_MINUTE);

      await showTab('visible');
      const first = await unreadReads();
      first[0]?.flush(anUnreadCount(4));
      await showTab('hidden');
      await elapse(ONE_MINUTE - 1);
      await showTab('visible');

      expect(first).toHaveLength(1);
      expect(await unreadReads()).toEqual([]);
    });

    it('ne relit pas quand l’onglet passe en arrière-plan', async () => {
      await startWith(3);
      await elapse(2 * ONE_MINUTE);

      await showTab('hidden');

      expect(await unreadReads()).toEqual([]);
    });
  });

  describe('déconnexion', () => {
    it('oublie le compte et cesse toute relecture', async () => {
      const store = await startWith(3);

      TestBed.inject(SessionStore).markSignedOut();
      await drain();
      const afterSignOut = [store.count(), store.badge()];
      await elapse(TEN_MINUTES);
      await showTab('hidden');
      await elapse(ONE_MINUTE);
      await showTab('visible');

      expect(afterSignOut).toEqual([null, null]);
      expect(await unreadReads()).toEqual([]);
    });
  });

  describe('échec d’une relecture', () => {
    it.each<[string, Reply]>([
      ['une erreur serveur', serverDown],
      ['une panne réseau', networkFailure],
    ])('garde le compte précédent, sans notification, après %s', async (_case, reply) => {
      const store = await startWith(3);
      const notifications = TestBed.inject(NotificationStore);

      await elapse(TEN_MINUTES);
      const [read] = await unreadReads();
      if (read === undefined) throw new Error('relecture attendue à l’échéance');
      reply(read);
      await drain();

      expect(store.count()).toEqual({ count: 3, more: false });
      expect(store.badge()).toEqual({ text: '3', label: ', 3 messages non lus' });
      expect(shownNotices(notifications)).toEqual([]);
    });

    it('rattrape le compte à la relecture suivante', async () => {
      const store = await startWith(3);
      await elapse(TEN_MINUTES);
      const [failed] = await unreadReads();
      if (failed === undefined) throw new Error('relecture attendue à l’échéance');
      serverDown(failed);

      await elapse(TEN_MINUTES);
      const [next] = await unreadReads();
      next?.flush(anUnreadCount(99, true));
      await drain();

      expect(store.count()).toEqual({ count: 99, more: true });
      expect(store.badge()).toEqual({ text: '99+', label: ', plus de 99 messages non lus' });
    });
  });

  describe('relecture exclusive', () => {
    it('n’envoie qu’une lecture tant que la précédente n’a pas répondu', async () => {
      const store = await start();
      await drain();

      void store.refresh();
      await elapse(TEN_MINUTES);
      const reads = await unreadReads();
      for (const read of reads) read.flush(anUnreadCount(1));
      await drain();

      expect(reads).toHaveLength(1);
      expect(store.count()).toEqual({ count: 1, more: false });
    });

    it('relit sur demande une fois la lecture précédente terminée', async () => {
      const store = await startWith(3);

      const refreshed = store.refresh();
      const reads = await unreadReads();
      reads[0]?.flush(anUnreadCount(7));
      await refreshed;

      expect(reads).toHaveLength(1);
      expect(store.count()).toEqual({ count: 7, more: false });
    });
  });

  describe('compte fourni par la lecture d’une conversation', () => {
    it('adopte le compte reçu, sans relire', async () => {
      const store = await startWith(3);

      store.accept(anUnreadCount(0));
      await drain();

      expect(store.count()).toEqual({ count: 0, more: false });
      expect(store.badge()).toBeNull();
      expect(await unreadReads()).toEqual([]);
    });
  });

  describe('stabilité de l’application', () => {
    it('n’ouvre aucune tâche en attente pour la relecture de fond', async () => {
      await startWith(3);
      const tasks = TestBed.inject(PendingTasks);
      const add = vi.spyOn(tasks, 'add');
      const run = vi.spyOn(tasks, 'run');

      await elapse(TEN_MINUTES);
      const reads = await unreadReads();
      reads[0]?.flush(anUnreadCount(4));
      await drain();

      expect(reads).toHaveLength(1);
      // provideHttpClientTesting() retire les requêtes de la stabilité : toute tâche viendrait du store.
      expect([add.mock.calls.length, run.mock.calls.length]).toEqual([0, 0]);
    });
  });
});
