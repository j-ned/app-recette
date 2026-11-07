import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { SessionStore } from './session.store';
import { AuthGateway } from './domain/auth.gateway';
import { HttpAuthGateway } from './infra/http-auth.gateway';
import { aSessionBody, aSessionUser } from './testing/session-body.builder';

const GET_SESSION = { method: 'GET', url: '/api/auth/get-session' };
const SIGN_OUT = { method: 'POST', url: '/api/auth/sign-out' };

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
    it('ferme la session côté serveur puis devient anonyme', async () => {
      const store = await startAuthenticated();

      const done = store.signOut();
      httpMock.expectOne(SIGN_OUT).flush({ success: true });
      await done;

      expect(store.state()).toEqual({ status: 'anonymous' });
      expect(store.viewerKey()).toBe('anon');
      expect(store.error()).toBeNull();
    });

    it.each([
      ['une erreur serveur', serverError],
      ['une panne réseau', networkError],
    ])(
      'reste connecté et signale l’échec de déconnexion après %s',
      async (_case: string, reply: Reply) => {
        const store = await startAuthenticated();

        const done = store.signOut();
        reply(httpMock.expectOne(SIGN_OUT));
        await done;

        expect(store.state()).toEqual({ status: 'authenticated', user: aSessionUser() });
        expect(store.error()).toBe('sign-out-failed');
      },
    );

    it('efface l’erreur quand une nouvelle tentative de déconnexion réussit', async () => {
      const store = await startAuthenticated();
      const failed = store.signOut();
      serverError(httpMock.expectOne(SIGN_OUT));
      await failed;

      const retried = store.signOut();
      httpMock.expectOne(SIGN_OUT).flush({ success: true });
      await retried;

      expect(store.state()).toEqual({ status: 'anonymous' });
      expect(store.error()).toBeNull();
    });
  });

  describe('markSignedOut', () => {
    it('repasse en anonyme sans aucune requête', async () => {
      const store = await startAuthenticated();

      store.markSignedOut();
      await settle();

      expect(store.state()).toEqual({ status: 'anonymous' });
      expect(store.user()).toBeNull();
      expect(store.viewerKey()).toBe('anon');
      httpMock.expectNone(GET_SESSION);
      httpMock.expectNone(SIGN_OUT);
    });
  });
});
