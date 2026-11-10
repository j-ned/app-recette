import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { FavoritesStore } from './favorites.store';
import { FavoritesGateway } from './domain/favorites.gateway';
import { HttpFavoritesGateway } from './infra/http-favorites.gateway';
import { appConfig } from '../../app.config';
import { NotificationStore } from '../../core/notifications/notification-store';
import { shownNotices } from '../../core/notifications/testing/shown-notices';
import { AuthGateway } from '../auth/domain/auth.gateway';
import { HttpAuthGateway } from '../auth/infra/http-auth.gateway';
import { sessionExpiredInterceptor } from '../auth/infra/session-expired.interceptor';
import { SessionStore } from '../auth/session.store';
import { aSessionBody } from '../auth/testing/session-body.builder';
import { GET_SESSION, answerSession } from '../auth/testing/auth-page.harness';
import { WRITE_FAILURES, type WriteFailure } from '../recipes/testing/write-failures';
import {
  ACCOUNT_FAVORITES,
  FAVORITE_WRITE_FAILURES,
  LOCAL_FAVORITES_KEY,
  MERGE_FAILED_MESSAGE,
  MERGE_FAVORITES,
  addFavorite,
  removeFavorite,
  storedFavoriteIds,
} from './testing/favorites-http';

interface Match {
  readonly method: string;
  readonly url: string;
}

const SIGN_OUT = { method: 'POST', url: '/api/auth/sign-out' };
const NO_CONTENT = { status: 204, statusText: 'No Content' };

const TEST_PROVIDERS = [
  provideHttpClient(withInterceptors([sessionExpiredInterceptor])),
  provideHttpClientTesting(),
  { provide: AuthGateway, useClass: HttpAuthGateway },
  { provide: FavoritesGateway, useClass: HttpFavoritesGateway },
];

const idsOf = (store: FavoritesStore): string[] => [...store.ids()].sort();

const seedLocal = (raw: string | null): void => {
  if (raw !== null) localStorage.setItem(LOCAL_FAVORITES_KEY, raw);
};

const startStore = async (sessionBody: object | null, localRaw: string | null = null) => {
  seedLocal(localRaw);
  TestBed.configureTestingModule({ providers: TEST_PROVIDERS });
  const httpMock = TestBed.inject(HttpTestingController);
  const store = TestBed.inject(FavoritesStore);
  const session = TestBed.inject(SessionStore);
  const notifications = TestBed.inject(NotificationStore);
  await answerSession(httpMock, sessionBody);
  TestBed.tick();
  const nextRequest = (match: Match) => vi.waitFor(() => httpMock.expectOne(match));
  const settle = async (): Promise<void> => {
    TestBed.tick();
    await TestBed.inject(ApplicationRef).whenStable();
  };
  return { httpMock, store, session, notifications, nextRequest, settle };
};

const startSignedIn = async (accountIds: readonly string[]) => {
  const started = await startStore(aSessionBody());
  (await started.nextRequest(ACCOUNT_FAVORITES)).flush({ recipeIds: accountIds });
  await vi.waitFor(() => {
    expect(idsOf(started.store)).toEqual([...accountIds].sort());
  });
  return started;
};

const signInLater = async (httpMock: HttpTestingController, session: SessionStore) => {
  const refreshed = session.refresh();
  await answerSession(httpMock, aSessionBody());
  await refreshed;
  TestBed.tick();
};

describe('FavoritesStore', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  describe('visiteur', () => {
    it('ne demande pas les favoris du compte tant que le lecteur est inconnu', () => {
      TestBed.configureTestingModule({ providers: TEST_PROVIDERS });
      const httpMock = TestBed.inject(HttpTestingController);
      TestBed.inject(SessionStore);
      TestBed.inject(FavoritesStore);
      TestBed.tick();

      httpMock.expectOne(GET_SESSION);
      expect(httpMock.match(ACCOUNT_FAVORITES)).toEqual([]);
      expect(httpMock.match(MERGE_FAVORITES)).toEqual([]);
    });

    it('retrouve les favoris enregistrés sur l’appareil, sans appel au serveur', async () => {
      const { httpMock, store, settle } = await startStore(null, '["tatin","curry"]');

      await settle();

      expect(idsOf(store)).toEqual(['curry', 'tatin']);
      expect(store.has('tatin')).toBe(true);
      expect(store.has('risotto')).toBe(false);
      httpMock.verify();
    });

    it('enregistre sur l’appareil la recette ajoutée, sans appel au serveur', async () => {
      const { httpMock, store, settle } = await startStore(null);

      await expect(store.toggle('tatin')).resolves.toBe('added');
      await settle();

      expect(idsOf(store)).toEqual(['tatin']);
      expect(storedFavoriteIds()).toEqual(['tatin']);
      httpMock.verify();
    });

    it('retire de l’appareil une recette déjà favorite, sans appel au serveur', async () => {
      const { httpMock, store, settle } = await startStore(null, '["tatin","curry"]');

      await expect(store.toggle('tatin')).resolves.toBe('removed');
      await settle();

      expect(idsOf(store)).toEqual(['curry']);
      expect(storedFavoriteIds()).toEqual(['curry']);
      httpMock.verify();
    });

    it.each([
      { label: 'un JSON illisible', raw: '["tatin"' },
      { label: 'une valeur qui n’est pas une liste', raw: '{"tatin":true}' },
      { label: 'un élément non textuel', raw: '["tatin",42]' },
    ])('part d’une liste vide quand l’appareil contient $label', async ({ raw }) => {
      const { httpMock, store, settle } = await startStore(null, raw);

      await settle();

      expect(idsOf(store)).toEqual([]);
      httpMock.verify();
    });
  });

  describe('connexion d’un visiteur qui a des favoris sur l’appareil', () => {
    it('fusionne une seule fois les favoris de l’appareil et adopte la liste du compte', async () => {
      const { httpMock, store, session, nextRequest } = await startStore(null, '["tatin","curry"]');

      await signInLater(httpMock, session);
      const merge = await nextRequest(MERGE_FAVORITES);
      const storedWhilePending = storedFavoriteIds();
      merge.flush({ recipeIds: ['curry', 'risotto', 'tatin'] });

      expect(merge.request.body).toEqual({ recipeIds: ['tatin', 'curry'] });
      expect(storedWhilePending).toEqual(['tatin', 'curry']);
      await vi.waitFor(() => {
        expect(idsOf(store)).toEqual(['curry', 'risotto', 'tatin']);
      });
      expect(localStorage.getItem(LOCAL_FAVORITES_KEY)).toBeNull();
      expect(httpMock.match(MERGE_FAVORITES)).toEqual([]);
      expect(httpMock.match(ACCOUNT_FAVORITES)).toEqual([]);
    });

    it.each(WRITE_FAILURES)(
      'garde les favoris de l’appareil et annonce l’échec de la fusion ($label)',
      async ({ reply }: WriteFailure) => {
        const { httpMock, session, notifications, nextRequest } = await startStore(
          null,
          '["tatin","curry"]',
        );

        await signInLater(httpMock, session);
        reply(await nextRequest(MERGE_FAVORITES));

        await vi.waitFor(() => {
          expect(shownNotices(notifications)).toEqual([
            { kind: 'warning', text: MERGE_FAILED_MESSAGE },
          ]);
        });
        expect(storedFavoriteIds()).toEqual(['tatin', 'curry']);
        expect(httpMock.match(MERGE_FAVORITES)).toEqual([]);
      },
    );

    it.each([
      { label: 'aucune clé', raw: null },
      { label: 'une liste vide', raw: '[]' },
      { label: 'une valeur corrompue', raw: '["tatin",42]' },
    ])(
      'lit les favoris du compte sans fusion quand l’appareil contient $label',
      async ({ raw }) => {
        const { httpMock, store, session, nextRequest } = await startStore(null, raw);

        await signInLater(httpMock, session);
        (await nextRequest(ACCOUNT_FAVORITES)).flush({ recipeIds: ['risotto'] });

        await vi.waitFor(() => {
          expect(idsOf(store)).toEqual(['risotto']);
        });
        expect(httpMock.match(MERGE_FAVORITES)).toEqual([]);
      },
    );
  });

  describe('démarrage avec une session déjà ouverte', () => {
    it('lit une seule fois les favoris du compte quand l’appareil n’en a pas', async () => {
      const { httpMock, store, nextRequest, settle } = await startStore(aSessionBody());

      (await nextRequest(ACCOUNT_FAVORITES)).flush({ recipeIds: ['risotto'] });
      await vi.waitFor(() => {
        expect(idsOf(store)).toEqual(['risotto']);
      });
      await settle();

      httpMock.verify();
    });

    it('fusionne une seule fois, sans autre lecture, quand l’appareil a des favoris', async () => {
      const { httpMock, store, nextRequest, settle } = await startStore(
        aSessionBody(),
        '["tatin"]',
      );

      const merge = await nextRequest(MERGE_FAVORITES);
      merge.flush({ recipeIds: ['risotto', 'tatin'] });
      await vi.waitFor(() => {
        expect(idsOf(store)).toEqual(['risotto', 'tatin']);
      });
      await settle();

      expect(merge.request.body).toEqual({ recipeIds: ['tatin'] });
      expect(localStorage.getItem(LOCAL_FAVORITES_KEY)).toBeNull();
      httpMock.verify();
    });
  });

  describe('utilisateur connecté', () => {
    it('ajoute la recette au compte et l’affiche sans attendre la réponse', async () => {
      const { httpMock, store, nextRequest, settle } = await startSignedIn(['curry']);

      const toggled = store.toggle('tatin');
      const shownWhilePending = idsOf(store);
      (await nextRequest(addFavorite('tatin'))).flush(null, NO_CONTENT);
      await expect(toggled).resolves.toBe('added');
      await settle();

      expect(shownWhilePending).toEqual(['curry', 'tatin']);
      expect(idsOf(store)).toEqual(['curry', 'tatin']);
      expect(localStorage.getItem(LOCAL_FAVORITES_KEY)).toBeNull();
      httpMock.verify();
    });

    it('retire la recette du compte et l’efface sans attendre la réponse', async () => {
      const { httpMock, store, nextRequest, settle } = await startSignedIn(['curry', 'tatin']);

      const toggled = store.toggle('tatin');
      const shownWhilePending = idsOf(store);
      (await nextRequest(removeFavorite('tatin'))).flush(null, NO_CONTENT);
      await expect(toggled).resolves.toBe('removed');
      await settle();

      expect(shownWhilePending).toEqual(['curry']);
      expect(idsOf(store)).toEqual(['curry']);
      expect(localStorage.getItem(LOCAL_FAVORITES_KEY)).toBeNull();
      httpMock.verify();
    });

    it.each(FAVORITE_WRITE_FAILURES)(
      'annule l’ajout affiché et annonce le refus ($label)',
      async ({ reply, kind, message }: WriteFailure) => {
        const { store, notifications, nextRequest } = await startSignedIn(['curry']);

        const toggled = store.toggle('tatin');
        reply(await nextRequest(addFavorite('tatin')));
        await expect(toggled).resolves.toBe('failed');

        await vi.waitFor(() => {
          expect(shownNotices(notifications)).toEqual([{ kind, text: message }]);
        });
        expect(idsOf(store)).toEqual(['curry']);
        expect(localStorage.getItem(LOCAL_FAVORITES_KEY)).toBeNull();
      },
    );

    it.each(FAVORITE_WRITE_FAILURES)(
      'annule le retrait affiché et annonce le refus ($label)',
      async ({ reply, kind, message }: WriteFailure) => {
        const { store, notifications, nextRequest } = await startSignedIn(['curry', 'tatin']);

        const toggled = store.toggle('tatin');
        reply(await nextRequest(removeFavorite('tatin')));
        await expect(toggled).resolves.toBe('failed');

        await vi.waitFor(() => {
          expect(shownNotices(notifications)).toEqual([{ kind, text: message }]);
        });
        expect(idsOf(store)).toEqual(['curry', 'tatin']);
      },
    );

    it('repasse en visiteur sans recopier les favoris du compte quand la session a expiré', async () => {
      const { store, session, notifications, nextRequest } = await startSignedIn(['curry']);

      const toggled = store.toggle('tatin');
      (await nextRequest(addFavorite('tatin'))).flush(
        { type: 'about:blank', title: 'Authentification requise', status: 401 },
        { status: 401, statusText: 'Unauthorized' },
      );
      await expect(toggled).resolves.toBe('failed');

      await vi.waitFor(() => {
        expect(shownNotices(notifications)).toEqual([
          {
            kind: 'warning',
            text: 'Votre session a expiré. Connectez-vous pour continuer.',
          },
        ]);
      });
      expect(session.state()).toEqual({ status: 'anonymous' });
      await vi.waitFor(() => {
        expect(idsOf(store)).toEqual([]);
      });
      expect(localStorage.getItem(LOCAL_FAVORITES_KEY)).toBeNull();
    });

    it('n’envoie qu’une écriture quand la même recette est basculée deux fois avant la réponse', async () => {
      const { httpMock, store, nextRequest, settle } = await startSignedIn([]);

      const first = store.toggle('tatin');
      const second = store.toggle('tatin');
      const put = await nextRequest(addFavorite('tatin'));

      expect(httpMock.match(removeFavorite('tatin'))).toEqual([]);
      expect(idsOf(store)).toEqual(['tatin']);
      put.flush(null, NO_CONTENT);
      await expect(Promise.all([first, second])).resolves.toEqual(['added', 'ignored']);
      await settle();
      expect(idsOf(store)).toEqual(['tatin']);
      httpMock.verify();
    });

    it('accepte une nouvelle bascule de la recette une fois l’écriture terminée', async () => {
      const { store, nextRequest } = await startSignedIn([]);
      const first = store.toggle('tatin');
      (await nextRequest(addFavorite('tatin'))).flush(null, NO_CONTENT);
      await expect(first).resolves.toBe('added');

      const second = store.toggle('tatin');
      (await nextRequest(removeFavorite('tatin'))).flush(null, NO_CONTENT);
      await expect(second).resolves.toBe('removed');

      expect(idsOf(store)).toEqual([]);
    });

    it('n’annule que la recette refusée quand deux bascules se croisent', async () => {
      const { store, nextRequest } = await startSignedIn([]);

      const tatin = store.toggle('tatin');
      const curry = store.toggle('curry');
      const tatinRequest = await nextRequest(addFavorite('tatin'));
      const curryRequest = await nextRequest(addFavorite('curry'));
      tatinRequest.flush(
        { type: 'about:blank', title: 'Erreur interne', status: 500 },
        { status: 500, statusText: 'Erreur' },
      );
      curryRequest.flush(null, NO_CONTENT);
      await expect(Promise.all([tatin, curry])).resolves.toEqual(['failed', 'added']);

      await vi.waitFor(() => {
        expect(idsOf(store)).toEqual(['curry']);
      });
    });
  });

  describe('déconnexion', () => {
    it('vide la liste sans recopier les favoris du compte sur l’appareil', async () => {
      const { httpMock, store, session, settle } = await startSignedIn(['curry', 'tatin']);

      const signingOut = session.signOut();
      httpMock.expectOne(SIGN_OUT).flush({ success: true });
      await signingOut;

      await vi.waitFor(() => {
        expect(idsOf(store)).toEqual([]);
      });
      await settle();
      expect(localStorage.getItem(LOCAL_FAVORITES_KEY)).toBeNull();
      httpMock.verify();
    });

    it('garde sur l’appareil, sans appel au serveur, les bascules faites après la déconnexion', async () => {
      const { httpMock, store, session, settle } = await startSignedIn(['curry']);
      const signingOut = session.signOut();
      httpMock.expectOne(SIGN_OUT).flush({ success: true });
      await signingOut;
      await vi.waitFor(() => {
        expect(idsOf(store)).toEqual([]);
      });

      await store.toggle('risotto');
      await settle();

      expect(idsOf(store)).toEqual(['risotto']);
      expect(storedFavoriteIds()).toEqual(['risotto']);
      httpMock.verify();
    });
  });

  describe('lecteur encore inconnu', () => {
    it('ignore une bascule tant que la session n’est pas connue', async () => {
      TestBed.configureTestingModule({ providers: TEST_PROVIDERS });
      const httpMock = TestBed.inject(HttpTestingController);
      TestBed.inject(SessionStore);
      const store = TestBed.inject(FavoritesStore);
      TestBed.tick();

      const toggled = store.toggle('tatin');

      expect(idsOf(store)).toEqual([]);
      expect(httpMock.match(addFavorite('tatin'))).toEqual([]);
      await expect(toggled).resolves.toBe('ignored');
      expect(localStorage.getItem(LOCAL_FAVORITES_KEY)).toBeNull();
      httpMock.expectOne(GET_SESSION);
      httpMock.verify();
    });
  });

  describe('lecture des favoris du compte', () => {
    it.each(WRITE_FAILURES.filter(({ status }) => [0, 429, 500, 503].includes(status)))(
      'annonce l’échec de la lecture sans la relancer ($label)',
      async ({ reply, kind, message }: WriteFailure) => {
        const { httpMock, store, notifications, nextRequest } = await startStore(aSessionBody());

        reply(await nextRequest(ACCOUNT_FAVORITES));

        await vi.waitFor(() => {
          expect(shownNotices(notifications)).toEqual([{ kind, text: message }]);
        });
        expect(idsOf(store)).toEqual([]);
        expect(localStorage.getItem(LOCAL_FAVORITES_KEY)).toBeNull();
        expect(httpMock.match(ACCOUNT_FAVORITES)).toEqual([]);
      },
    );

    it('garde la recette basculée pendant la lecture quand celle-ci échoue', async () => {
      const { store, notifications, nextRequest } = await startStore(aSessionBody());
      const read = await nextRequest(ACCOUNT_FAVORITES);

      const toggled = store.toggle('tatin');
      (await nextRequest(addFavorite('tatin'))).flush(null, NO_CONTENT);
      await toggled;
      read.flush(
        { type: 'about:blank', title: 'Erreur interne', status: 500 },
        { status: 500, statusText: 'Erreur' },
      );

      await vi.waitFor(() => {
        expect(shownNotices(notifications)).toEqual([
          {
            kind: 'error',
            text: 'Le service est indisponible. Réessayez plus tard.',
          },
        ]);
      });
      expect(idsOf(store)).toEqual(['tatin']);
    });

    it('rejoue sur la liste servie l’ajout acquitté pendant la lecture', async () => {
      const { httpMock, store, nextRequest, settle } = await startStore(aSessionBody());
      const read = await nextRequest(ACCOUNT_FAVORITES);

      const toggled = store.toggle('curry');
      const shownWhilePending = idsOf(store);
      (await nextRequest(addFavorite('curry'))).flush(null, NO_CONTENT);
      await toggled;
      read.flush({ recipeIds: ['risotto'] });

      expect(shownWhilePending).toEqual(['curry']);
      await vi.waitFor(() => {
        expect(idsOf(store)).toEqual(['curry', 'risotto']);
      });
      await settle();
      httpMock.verify();
    });

    it('rejoue sur la liste servie l’ajout encore en cours quand la lecture répond', async () => {
      const { httpMock, store, nextRequest, settle } = await startStore(aSessionBody());
      const read = await nextRequest(ACCOUNT_FAVORITES);

      const toggled = store.toggle('curry');
      const put = await nextRequest(addFavorite('curry'));
      read.flush({ recipeIds: ['risotto'] });
      await vi.waitFor(() => {
        expect(idsOf(store)).toEqual(['curry', 'risotto']);
      });
      put.flush(null, NO_CONTENT);
      await toggled;
      await settle();

      expect(idsOf(store)).toEqual(['curry', 'risotto']);
      httpMock.verify();
    });

    it('rejoue sur la liste servie le retrait acquitté pendant la lecture', async () => {
      const { httpMock, store, nextRequest, settle } = await startStore(aSessionBody());
      const read = await nextRequest(ACCOUNT_FAVORITES);

      const added = store.toggle('curry');
      (await nextRequest(addFavorite('curry'))).flush(null, NO_CONTENT);
      await added;
      const removed = store.toggle('curry');
      (await nextRequest(removeFavorite('curry'))).flush(null, NO_CONTENT);
      await removed;
      read.flush({ recipeIds: ['curry', 'risotto'] });

      await vi.waitFor(() => {
        expect(idsOf(store)).toEqual(['risotto']);
      });
      await settle();
      httpMock.verify();
    });

    it('rejoue sur l’union servie l’ajout acquitté pendant la fusion', async () => {
      const { httpMock, store, nextRequest, settle } = await startStore(
        aSessionBody(),
        '["tatin"]',
      );
      const merge = await nextRequest(MERGE_FAVORITES);

      const toggled = store.toggle('curry');
      (await nextRequest(addFavorite('curry'))).flush(null, NO_CONTENT);
      await toggled;
      merge.flush({ recipeIds: ['risotto', 'tatin'] });

      await vi.waitFor(() => {
        expect(idsOf(store)).toEqual(['curry', 'risotto', 'tatin']);
      });
      await settle();
      httpMock.verify();
    });

    it('rejoue sur l’union servie le retrait acquitté pendant la fusion', async () => {
      const { httpMock, store, session, nextRequest, settle } = await startStore(
        null,
        '["tatin","curry"]',
      );
      await signInLater(httpMock, session);
      const merge = await nextRequest(MERGE_FAVORITES);

      const toggled = store.toggle('tatin');
      (await nextRequest(removeFavorite('tatin'))).flush(null, NO_CONTENT);
      await toggled;
      merge.flush({ recipeIds: ['curry', 'risotto', 'tatin'] });

      await vi.waitFor(() => {
        expect(idsOf(store)).toEqual(['curry', 'risotto']);
      });
      await settle();
      httpMock.verify();
    });
  });

  describe('favoris de l’appareil pendant la fusion', () => {
    it('montre les favoris de l’appareil pendant puis après la fusion refusée à la connexion', async () => {
      const { httpMock, store, session, notifications, nextRequest } = await startStore(
        null,
        '["tatin","curry"]',
      );

      await signInLater(httpMock, session);
      const merge = await nextRequest(MERGE_FAVORITES);
      const shownWhilePending = idsOf(store);
      merge.flush(
        { type: 'about:blank', title: 'Erreur interne', status: 500 },
        { status: 500, statusText: 'Erreur' },
      );

      await vi.waitFor(() => {
        expect(shownNotices(notifications)).toEqual([
          { kind: 'warning', text: MERGE_FAILED_MESSAGE },
        ]);
      });
      expect(shownWhilePending).toEqual(['curry', 'tatin']);
      expect(idsOf(store)).toEqual(['curry', 'tatin']);
    });

    it('montre au démarrage les favoris de l’appareil pendant la fusion puis l’union servie', async () => {
      const { store, nextRequest } = await startStore(aSessionBody(), '["tatin","curry"]');

      const merge = await nextRequest(MERGE_FAVORITES);
      const shownWhilePending = idsOf(store);
      merge.flush({ recipeIds: ['curry', 'risotto', 'tatin'] });

      expect(shownWhilePending).toEqual(['curry', 'tatin']);
      await vi.waitFor(() => {
        expect(idsOf(store)).toEqual(['curry', 'risotto', 'tatin']);
      });
    });

    it('garde affichés au démarrage les favoris de l’appareil quand la fusion est refusée', async () => {
      const { store, notifications, nextRequest } = await startStore(
        aSessionBody(),
        '["tatin","curry"]',
      );

      (await nextRequest(MERGE_FAVORITES)).flush(
        { type: 'about:blank', title: 'Erreur interne', status: 500 },
        { status: 500, statusText: 'Erreur' },
      );

      await vi.waitFor(() => {
        expect(shownNotices(notifications)).toEqual([
          { kind: 'warning', text: MERGE_FAILED_MESSAGE },
        ]);
      });
      expect(idsOf(store)).toEqual(['curry', 'tatin']);
      expect(storedFavoriteIds()).toEqual(['tatin', 'curry']);
    });
  });

  describe('bascule refusée après la réponse du compte', () => {
    const SERVER_ERROR = {
      body: { type: 'about:blank', title: 'Erreur interne', status: 500 },
      init: { status: 500, statusText: 'Erreur' },
    };
    const UNAVAILABLE = {
      kind: 'error',
      text: 'Le service est indisponible. Réessayez plus tard.',
    };

    it('garde l’ajout refusé que la lecture a montré déjà présent sur le compte', async () => {
      const { httpMock, store, notifications, nextRequest, settle } =
        await startStore(aSessionBody());
      const read = await nextRequest(ACCOUNT_FAVORITES);
      const toggled = store.toggle('curry');
      const put = await nextRequest(addFavorite('curry'));
      read.flush({ recipeIds: ['curry', 'risotto'] });
      await vi.waitFor(() => {
        expect(idsOf(store)).toEqual(['curry', 'risotto']);
      });

      put.flush(SERVER_ERROR.body, SERVER_ERROR.init);
      await toggled;
      await settle();

      expect(shownNotices(notifications)).toEqual([UNAVAILABLE]);
      expect(idsOf(store)).toEqual(['curry', 'risotto']);
      httpMock.verify();
    });

    it('retire l’ajout refusé que la lecture a montré absent du compte', async () => {
      const { httpMock, store, notifications, nextRequest, settle } =
        await startStore(aSessionBody());
      const read = await nextRequest(ACCOUNT_FAVORITES);
      const toggled = store.toggle('curry');
      const put = await nextRequest(addFavorite('curry'));
      read.flush({ recipeIds: ['risotto'] });
      await vi.waitFor(() => {
        expect(idsOf(store)).toEqual(['curry', 'risotto']);
      });

      put.flush(SERVER_ERROR.body, SERVER_ERROR.init);
      await toggled;
      await settle();

      expect(shownNotices(notifications)).toEqual([UNAVAILABLE]);
      expect(idsOf(store)).toEqual(['risotto']);
      httpMock.verify();
    });

    it('rétablit le retrait refusé que l’union servie a montré présent sur le compte', async () => {
      const { httpMock, store, session, notifications, nextRequest, settle } = await startStore(
        null,
        '["tatin","curry"]',
      );
      await signInLater(httpMock, session);
      const merge = await nextRequest(MERGE_FAVORITES);
      const toggled = store.toggle('tatin');
      const remove = await nextRequest(removeFavorite('tatin'));
      merge.flush({ recipeIds: ['curry', 'risotto', 'tatin'] });
      await vi.waitFor(() => {
        expect(idsOf(store)).toEqual(['curry', 'risotto']);
      });

      remove.flush(SERVER_ERROR.body, SERVER_ERROR.init);
      await toggled;
      await settle();

      expect(shownNotices(notifications)).toEqual([UNAVAILABLE]);
      expect(idsOf(store)).toEqual(['curry', 'risotto', 'tatin']);
      httpMock.verify();
    });

    it('laisse retiré le retrait refusé que l’union servie a montré absent du compte', async () => {
      const { httpMock, store, session, notifications, nextRequest, settle } = await startStore(
        null,
        '["tatin","curry"]',
      );
      await signInLater(httpMock, session);
      const merge = await nextRequest(MERGE_FAVORITES);
      const toggled = store.toggle('tatin');
      const remove = await nextRequest(removeFavorite('tatin'));
      merge.flush({ recipeIds: ['curry', 'risotto'] });
      await vi.waitFor(() => {
        expect(idsOf(store)).toEqual(['curry', 'risotto']);
      });

      remove.flush(SERVER_ERROR.body, SERVER_ERROR.init);
      await toggled;
      await settle();

      expect(shownNotices(notifications)).toEqual([UNAVAILABLE]);
      expect(idsOf(store)).toEqual(['curry', 'risotto']);
      httpMock.verify();
    });

    it('rétablit le retrait refusé d’une recette ajoutée pendant la lecture', async () => {
      const { httpMock, store, notifications, nextRequest, settle } =
        await startStore(aSessionBody());
      const read = await nextRequest(ACCOUNT_FAVORITES);
      const added = store.toggle('curry');
      (await nextRequest(addFavorite('curry'))).flush(null, NO_CONTENT);
      await added;
      const removed = store.toggle('curry');
      const remove = await nextRequest(removeFavorite('curry'));
      read.flush({ recipeIds: ['risotto'] });
      await vi.waitFor(() => {
        expect(idsOf(store)).toEqual(['risotto']);
      });

      remove.flush(SERVER_ERROR.body, SERVER_ERROR.init);
      await removed;
      await settle();

      expect(shownNotices(notifications)).toEqual([UNAVAILABLE]);
      expect(idsOf(store)).toEqual(['curry', 'risotto']);
      httpMock.verify();
    });
  });

  describe('réponse arrivée après un changement de lecteur', () => {
    it('n’affiche pas les favoris du compte reçus après la déconnexion', async () => {
      const { httpMock, store, session, nextRequest, settle } = await startStore(aSessionBody());
      const read = await nextRequest(ACCOUNT_FAVORITES);

      const signingOut = session.signOut();
      httpMock.expectOne(SIGN_OUT).flush({ success: true });
      await signingOut;
      await settle();
      read.flush({ recipeIds: ['risotto'] });
      await settle();

      expect(idsOf(store)).toEqual([]);
      expect(localStorage.getItem(LOCAL_FAVORITES_KEY)).toBeNull();
    });

    it('n’affiche pas les favoris d’un compte précédent reçus après ceux du compte courant', async () => {
      const { httpMock, store, session, nextRequest, settle } = await startStore(aSessionBody());
      const previousRead = await nextRequest(ACCOUNT_FAVORITES);

      const refreshed = session.refresh();
      await answerSession(httpMock, aSessionBody({ id: 'user-bob' }));
      await refreshed;
      TestBed.tick();
      (await nextRequest(ACCOUNT_FAVORITES)).flush({ recipeIds: ['curry'] });
      await vi.waitFor(() => {
        expect(idsOf(store)).toEqual(['curry']);
      });
      previousRead.flush({ recipeIds: ['risotto'] });
      await settle();

      expect(idsOf(store)).toEqual(['curry']);
    });

    it('n’affiche pas l’union reçue après la déconnexion mais vide la clé de l’appareil fusionnée', async () => {
      const { httpMock, store, session, nextRequest, settle } = await startStore(null, '["tatin"]');
      await signInLater(httpMock, session);
      const merge = await nextRequest(MERGE_FAVORITES);

      const signingOut = session.signOut();
      httpMock.expectOne(SIGN_OUT).flush({ success: true });
      await signingOut;
      await settle();
      merge.flush({ recipeIds: ['risotto', 'tatin'] });
      await vi.waitFor(() => {
        expect(localStorage.getItem(LOCAL_FAVORITES_KEY)).toBeNull();
      });
      await settle();

      expect(idsOf(store)).toEqual(['tatin']);
    });
  });

  it('est branché dans la configuration de l’application', async () => {
    TestBed.configureTestingModule({
      providers: [...appConfig.providers, provideHttpClientTesting()],
    });
    const httpMock = TestBed.inject(HttpTestingController);
    const store = TestBed.inject(FavoritesStore);
    await answerSession(httpMock, aSessionBody());
    TestBed.tick();

    (await vi.waitFor(() => httpMock.expectOne(ACCOUNT_FAVORITES))).flush({
      recipeIds: ['risotto'],
    });

    await vi.waitFor(() => {
      expect(idsOf(store)).toEqual(['risotto']);
    });
  });
});
