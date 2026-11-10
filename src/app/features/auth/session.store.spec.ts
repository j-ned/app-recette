import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { SessionStore } from './session.store';
import { AuthGateway } from './domain/auth.gateway';
import { HttpAuthGateway } from './infra/http-auth.gateway';
import { aSessionBody, aSessionUser } from './testing/session-body.builder';
import { NotificationStore } from '../../core/notifications/notification-store';
import { shownNotices } from '../../core/notifications/testing/shown-notices';

const GET_SESSION = { method: 'GET', url: '/api/auth/get-session' };
const SIGN_OUT = { method: 'POST', url: '/api/auth/sign-out' };
const SIGNED_OUT = { kind: 'info', text: 'Déconnexion effectuée.' } as const;
const UNAVAILABLE = {
  kind: 'error',
  text: 'Le service est indisponible. Réessayez plus tard.',
} as const;
const OFFLINE = {
  kind: 'error',
  text: 'Connexion au serveur impossible. Vérifiez votre réseau.',
} as const;

type Reply = (req: ReturnType<HttpTestingController['expectOne']>) => void;

const serverError: Reply = (req) => {
  req.flush(null, { status: 500, statusText: 'Internal Server Error' });
};
const networkError: Reply = (req) => {
  req.error(new ProgressEvent('error'));
};

describe('SessionStore', () => {
  let httpMock: HttpTestingController;

  const settle = (): Promise<void> => TestBed.inject(ApplicationRef).whenStable();

  const startStore = (): SessionStore => {
    const store = TestBed.inject(SessionStore);
    httpMock = TestBed.inject(HttpTestingController);
    return store;
  };

  const startAuthenticated = async (): Promise<SessionStore> => {
    const store = startStore();
    httpMock.expectOne(GET_SESSION).flush(aSessionBody());
    await settle();
    return store;
  };

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthGateway, useClass: HttpAuthGateway },
      ],
    });
  });

  afterEach(() => {
    httpMock.verify();
  });

  describe('au démarrage', () => {
    it('est en chargement tant que get-session n’a pas répondu', () => {
      const store = startStore();

      httpMock.expectOne(GET_SESSION);
      expect(store.state()).toEqual({ status: 'loading' });
      expect(store.isAuthenticated()).toBe(false);
      expect(store.user()).toBeNull();
    });

    it('devient authentifié avec l’utilisateur d’une session valide', async () => {
      const store = startStore();

      httpMock.expectOne(GET_SESSION).flush(aSessionBody());
      await settle();

      expect(store.state()).toEqual({ status: 'authenticated', user: aSessionUser() });
      expect(store.user()).toEqual(aSessionUser());
      expect(store.isAuthenticated()).toBe(true);
      expect(store.viewerKey()).toBe('user-ana');
      expect(store.error()).toBeNull();
    });

    it('devient anonyme quand le serveur répond sans session', async () => {
      const store = startStore();

      httpMock.expectOne(GET_SESSION).flush(null);
      await settle();

      expect(store.state()).toEqual({ status: 'anonymous' });
      expect(store.user()).toBeNull();
      expect(store.isAuthenticated()).toBe(false);
      expect(store.viewerKey()).toBe('anon');
      expect(store.error()).toBeNull();
    });

    it.each([
      ['un utilisateur sans email', { ...aSessionBody(), user: { id: 'user-ana', name: 'Ana' } }],
      [
        'une expiration qui n’est pas une date',
        { ...aSessionBody(), session: { expiresAt: 'demain' } },
      ],
      ['un corps qui n’est pas une session', 'ok'],
    ])(
      'reste anonyme et signale une réponse invalide pour %s',
      async (_case: string, body: string | object) => {
        const store = startStore();

        httpMock.expectOne(GET_SESSION).flush(body);
        await settle();

        expect(store.state()).toEqual({ status: 'anonymous' });
        expect(store.isAuthenticated()).toBe(false);
        expect(store.error()).toBe('invalid-response');
      },
    );

    it.each([
      ['une erreur serveur', serverError],
      ['une panne réseau', networkError],
    ])(
      'sort du chargement en anonyme et signale la session indisponible après %s',
      async (_case: string, reply: Reply) => {
        const store = startStore();

        reply(httpMock.expectOne(GET_SESSION));
        await settle();

        expect(store.state()).toEqual({ status: 'anonymous' });
        expect(store.error()).toBe('unavailable');
      },
    );

    it('ne copie ni la session ni l’utilisateur dans le stockage du navigateur', async () => {
      await startAuthenticated();

      expect(localStorage.length).toBe(0);
      expect(sessionStorage.length).toBe(0);
    });
  });

  describe('signOut', () => {
    it('ferme la session côté serveur, devient anonyme et annonce la déconnexion', async () => {
      const store = await startAuthenticated();

      const done = store.signOut();
      httpMock.expectOne(SIGN_OUT).flush({ success: true });
      await done;

      expect(store.state()).toEqual({ status: 'anonymous' });
      expect(store.viewerKey()).toBe('anon');
      expect(store.error()).toBeNull();
      expect(shownNotices(TestBed.inject(NotificationStore))).toEqual([SIGNED_OUT]);
    });

    it.each([
      ['une erreur serveur', serverError, UNAVAILABLE],
      ['une panne réseau', networkError, OFFLINE],
    ])(
      'reste connecté et notifie l’échec de déconnexion après %s',
      async (_case: string, reply: Reply, notice: { kind: string; text: string }) => {
        const store = await startAuthenticated();

        const done = store.signOut();
        reply(httpMock.expectOne(SIGN_OUT));
        await done;

        expect(store.state()).toEqual({ status: 'authenticated', user: aSessionUser() });
        expect(shownNotices(TestBed.inject(NotificationStore))).toEqual([notice]);
        expect(store.error()).toBeNull();
      },
    );

    it('traite un 401 de déconnexion comme une déconnexion faite : session vidée et annoncée', async () => {
      const store = await startAuthenticated();

      const done = store.signOut();
      httpMock
        .expectOne(SIGN_OUT)
        .flush(
          { type: 'about:blank', title: 'Authentification requise', status: 401 },
          { status: 401, statusText: 'Unauthorized' },
        );
      await done;

      expect(store.state()).toEqual({ status: 'anonymous' });
      expect(store.viewerKey()).toBe('anon');
      expect(store.error()).toBeNull();
      expect(shownNotices(TestBed.inject(NotificationStore))).toEqual([SIGNED_OUT]);
    });

    it('garde la session et notifie l’erreur quand la déconnexion répond 403', async () => {
      const store = await startAuthenticated();

      const done = store.signOut();
      httpMock
        .expectOne(SIGN_OUT)
        .flush(
          { type: 'about:blank', title: 'Interdit', status: 403 },
          { status: 403, statusText: 'Forbidden' },
        );
      await done;

      expect(store.state()).toEqual({ status: 'authenticated', user: aSessionUser() });
      expect(shownNotices(TestBed.inject(NotificationStore))).toEqual([
        { kind: 'error', text: 'Cette action ne vous est pas autorisée.' },
      ]);
    });

    it('annonce la déconnexion quand une nouvelle tentative réussit après un échec', async () => {
      const store = await startAuthenticated();
      const failed = store.signOut();
      serverError(httpMock.expectOne(SIGN_OUT));
      await failed;

      const retried = store.signOut();
      httpMock.expectOne(SIGN_OUT).flush({ success: true });
      await retried;

      expect(store.state()).toEqual({ status: 'anonymous' });
      expect(store.error()).toBeNull();
      expect(shownNotices(TestBed.inject(NotificationStore))).toEqual([UNAVAILABLE, SIGNED_OUT]);
    });
  });

  describe('markSignedOut', () => {
    it('repasse en anonyme sans aucune requête ni annonce de déconnexion', async () => {
      const store = await startAuthenticated();

      store.markSignedOut();
      await settle();

      expect(shownNotices(TestBed.inject(NotificationStore))).toEqual([]);
      expect(store.state()).toEqual({ status: 'anonymous' });
      expect(store.user()).toBeNull();
      expect(store.viewerKey()).toBe('anon');
      httpMock.expectNone(GET_SESSION);
      httpMock.expectNone(SIGN_OUT);
    });
  });
});
