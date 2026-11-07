import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { GuardsCheckStart, NavigationEnd, Router, provideRouter } from '@angular/router';
import { requireSession } from './require-session.guard';
import { AuthGateway } from './domain/auth.gateway';
import { HttpAuthGateway } from './infra/http-auth.gateway';
import { SessionStore } from './session.store';
import { aSessionBody } from './testing/session-body.builder';
import { GET_SESSION, answerSession, pathOf, refuse } from './testing/auth-page.harness';

const startRouter = () => {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: '', children: [] },
        { path: 'connexion', children: [] },
        { path: 'recettes/nouvelle', canActivate: [requireSession], children: [] },
      ]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: AuthGateway, useClass: HttpAuthGateway },
    ],
  });
  TestBed.inject(SessionStore);
  const router = TestBed.inject(Router);
  const httpMock = TestBed.inject(HttpTestingController);
  const arrivals: string[] = [];
  let checkingGuards = false;
  router.events.subscribe((event) => {
    if (event instanceof GuardsCheckStart) checkingGuards = true;
    if (event instanceof NavigationEnd) arrivals.push(event.urlAfterRedirects);
  });
  const visit = (url: string) => router.navigateByUrl(url).catch((error: unknown) => error);
  return { router, httpMock, arrivals, visit, isCheckingGuards: () => checkingGuards };
};

const returnUrlOf = (router: Router) => router.parseUrl(router.url).queryParamMap.get('returnUrl');

describe('requireSession', () => {
  it('envoie un visiteur anonyme se connecter avec l’adresse demandée en retour', async () => {
    const { router, httpMock, visit } = startRouter();
    await answerSession(httpMock, null);

    await visit('/recettes/nouvelle');

    expect(router.url).toBe('/connexion?returnUrl=%2Frecettes%2Fnouvelle');
  });

  it('garde la query de l’adresse demandée dans le retour', async () => {
    const { router, httpMock, visit } = startRouter();
    await answerSession(httpMock, null);

    await visit('/recettes/nouvelle?source=navbar&etape=2');

    expect(pathOf(router.url)).toBe('/connexion');
    expect(returnUrlOf(router)).toBe('/recettes/nouvelle?source=navbar&etape=2');
  });

  it('construit le retour depuis l’adresse interne demandée, jamais depuis une valeur reçue', async () => {
    const { router, httpMock, visit } = startRouter();
    await answerSession(httpMock, null);
    const requested = '/recettes/nouvelle?returnUrl=https%3A%2F%2Fevil.example';

    await visit(requested);

    expect(returnUrlOf(router)).toBe(router.serializeUrl(router.parseUrl(requested)));
  });

  it('laisse passer un utilisateur connecté', async () => {
    const { router, httpMock, visit, arrivals } = startRouter();
    await answerSession(httpMock, aSessionBody());

    await visit('/recettes/nouvelle');

    expect(router.url).toBe('/recettes/nouvelle');
    expect(arrivals).toEqual(['/recettes/nouvelle']);
  });

  describe('tant que la session est inconnue', () => {
    it('attend sa résolution puis laisse passer un utilisateur connecté', async () => {
      const { router, httpMock, visit, arrivals, isCheckingGuards } = startRouter();

      const navigation = visit('/recettes/nouvelle');
      await vi.waitFor(() => {
        expect(isCheckingGuards()).toBe(true);
      });
      expect(router.url).toBe('/');
      expect(arrivals).toEqual([]);
      await answerSession(httpMock, aSessionBody());
      await navigation;

      expect(router.url).toBe('/recettes/nouvelle');
      expect(arrivals).toEqual(['/recettes/nouvelle']);
    });

    it('attend sa résolution puis envoie un visiteur anonyme se connecter', async () => {
      const { router, httpMock, visit, arrivals, isCheckingGuards } = startRouter();

      const navigation = visit('/recettes/nouvelle');
      await vi.waitFor(() => {
        expect(isCheckingGuards()).toBe(true);
      });
      expect(arrivals).toEqual([]);
      await answerSession(httpMock, null);
      await navigation;

      await vi.waitFor(() => {
        expect(router.url).toBe('/connexion?returnUrl=%2Frecettes%2Fnouvelle');
      });
      expect(arrivals).toEqual(['/connexion?returnUrl=%2Frecettes%2Fnouvelle']);
    });

    it('envoie se connecter quand la session ne peut pas être lue', async () => {
      const { router, httpMock, visit, isCheckingGuards } = startRouter();

      const navigation = visit('/recettes/nouvelle');
      await vi.waitFor(() => {
        expect(isCheckingGuards()).toBe(true);
      });
      refuse(503, null)(httpMock.expectOne(GET_SESSION));
      await navigation;

      await vi.waitFor(() => {
        expect(router.url).toBe('/connexion?returnUrl=%2Frecettes%2Fnouvelle');
      });
    });
  });
});
