import { Location } from '@angular/common';
import { provideLocationMocks } from '@angular/common/testing';
import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { appConfig } from '../../app.config';
import { NotificationStore } from '../../core/notifications/notification-store';
import { shownNotices } from '../../core/notifications/testing/shown-notices';
import { GET_SESSION, type Reply, networkFailure, refuse } from './testing/auth-page.harness';
import { aSessionBody } from './testing/session-body.builder';
import { SessionStore } from './session.store';

const WELCOME = { kind: 'success', text: 'Connexion réussie. Bienvenue, Ana Lefèvre !' } as const;

const bootApp = () => {
  TestBed.configureTestingModule({
    providers: [...appConfig.providers, provideHttpClientTesting(), provideLocationMocks()],
  });
  const router = TestBed.inject(Router);
  const location = TestBed.inject(Location);
  const pushed = vi.spyOn(location, 'go');
  const replaced = vi.spyOn(location, 'replaceState');
  const httpMock = TestBed.inject(HttpTestingController);
  const session = TestBed.inject(SessionStore);
  const notices = () => shownNotices(TestBed.inject(NotificationStore));
  const answerSession = async (reply: Reply): Promise<void> => {
    reply(httpMock.expectOne(GET_SESSION));
    await vi.waitFor(() => {
      expect(session.state().status).not.toBe('loading');
    });
  };
  const pushedPaths = () => pushed.mock.calls.map(([path]) => path);
  const replacedPaths = () => replaced.mock.calls.map(([path]) => path);
  return { router, httpMock, session, notices, answerSession, pushedPaths, replacedPaths };
};

const signedInAs =
  (body: object): Reply =>
  (req) => {
    req.flush(body);
  };

describe('SignInWelcome — retour marqué d’une connexion par redirection', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('souhaite la bienvenue une fois la session lue, puis retire la marque sans toucher aux autres paramètres', async () => {
    const { router, notices, answerSession, pushedPaths, replacedPaths } = bootApp();

    await router.navigateByUrl('/?tri=recent&connexion=reussie');
    expect(notices()).toEqual([]);
    await answerSession(signedInAs(aSessionBody()));

    await vi.waitFor(() => {
      expect(router.url).toBe('/?tri=recent');
    });
    expect(notices()).toEqual([WELCOME]);
    expect(pushedPaths()).toEqual(['/?tri=recent&connexion=reussie']);
    expect(replacedPaths().at(-1)).toBe('/?tri=recent');
  });

  it('souhaite la bienvenue sur une page protégée atteinte après la lecture de la session', async () => {
    const { router, notices, answerSession } = bootApp();

    const navigation = router.navigateByUrl('/compte/favoris?connexion=reussie');
    await answerSession(signedInAs(aSessionBody()));
    await navigation;

    await vi.waitFor(() => {
      expect(router.url).toBe('/compte/favoris');
    });
    expect(notices()).toEqual([WELCOME]);
  });

  it('garde le fragment de l’adresse en retirant la marque', async () => {
    const { router, notices, answerSession } = bootApp();

    const navigation = router.navigateByUrl('/recettes/nouvelle?connexion=reussie#etape-2');
    await answerSession(signedInAs(aSessionBody()));
    await navigation;

    await vi.waitFor(() => {
      expect(router.url).toBe('/recettes/nouvelle#etape-2');
    });
    expect(notices()).toEqual([WELCOME]);
  });

  it('souhaite la bienvenue sans nom quand la session n’en a pas', async () => {
    const { router, notices, answerSession } = bootApp();

    await router.navigateByUrl('/?connexion=reussie');
    await answerSession(signedInAs(aSessionBody({ name: '' })));

    await vi.waitFor(() => {
      expect(router.url).toBe('/');
    });
    expect(notices()).toEqual([{ kind: 'success', text: 'Connexion réussie. Bienvenue !' }]);
  });

  it.each<[string, Reply]>([
    [
      'aucune session',
      (req) => {
        req.flush(null);
      },
    ],
    ['une lecture de session en erreur', refuse(500, null)],
    ['une lecture de session impossible', networkFailure],
  ])(
    'retire la marque sans souhaiter la bienvenue quand le retour donne %s',
    async (_case, reply) => {
      const { router, notices, answerSession } = bootApp();

      await router.navigateByUrl('/?tri=recent&connexion=reussie');
      await answerSession(reply);

      await vi.waitFor(() => {
        expect(router.url).toBe('/?tri=recent');
      });
      expect(notices()).toEqual([]);
    },
  );

  it('ne souhaite rien au simple rechargement d’une session déjà ouverte', async () => {
    const { router, notices, answerSession, pushedPaths, replacedPaths } = bootApp();

    await router.navigateByUrl('/?tri=recent');
    await answerSession(signedInAs(aSessionBody()));
    await TestBed.inject(ApplicationRef).whenStable();

    expect(notices()).toEqual([]);
    expect(router.url).toBe('/?tri=recent');
    expect(pushedPaths()).toEqual(['/?tri=recent']);
    expect(replacedPaths()).toEqual([]);
  });

  it('ne souhaite la bienvenue qu’une fois, même quand la session est relue ensuite', async () => {
    const { router, httpMock, session, notices, answerSession } = bootApp();

    await router.navigateByUrl('/?connexion=reussie');
    await answerSession(signedInAs(aSessionBody()));
    await vi.waitFor(() => {
      expect(router.url).toBe('/');
    });

    const reread = session.refresh();
    httpMock.expectOne(GET_SESSION).flush(aSessionBody({ name: 'Ana L.' }));
    await reread;
    await TestBed.inject(ApplicationRef).whenStable();

    expect(session.user()?.name).toBe('Ana L.');
    expect(notices()).toEqual([WELCOME]);
  });
});
