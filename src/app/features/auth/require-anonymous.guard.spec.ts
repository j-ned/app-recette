import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { GuardsCheckStart, NavigationEnd, Router, provideRouter } from '@angular/router';
import { requireAnonymous } from './require-anonymous.guard';
import { AuthGateway } from './domain/auth.gateway';
import { HttpAuthGateway } from './infra/http-auth.gateway';
import { SessionStore } from './session.store';
import { aSessionBody } from './testing/session-body.builder';
import { answerSession } from './testing/auth-page.harness';

const startRouter = () => {
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: '', children: [] },
        { path: 'recettes/nouvelle', children: [] },
        { path: 'connexion', canActivate: [requireAnonymous], children: [] },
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

describe('requireAnonymous', () => {
  it('laisse un visiteur anonyme ouvrir l’écran avec son retour', async () => {
    const { router, httpMock, visit } = startRouter();
    await answerSession(httpMock, null);

    await visit('/connexion?returnUrl=%2Frecettes%2Fnouvelle');

    expect(router.url).toBe('/connexion?returnUrl=%2Frecettes%2Fnouvelle');
  });

  it.each([
    ['sans retour', '/connexion', '/'],
    ['avec un retour interne', '/connexion?returnUrl=%2Frecettes%2Fnouvelle', '/recettes/nouvelle'],
    ['avec un retour absolu externe', '/connexion?returnUrl=https%3A%2F%2Fevil.example', '/'],
    ['avec un retour protocol-relative', '/connexion?returnUrl=%2F%2Fevil.example', '/'],
    ['avec un retour à antislash', '/connexion?returnUrl=%2F%5Cevil.example', '/'],
  ])(
    'renvoie un utilisateur connecté vers son intention validée %s',
    async (_case: string, url: string, expected: string) => {
      const { router, httpMock, visit, arrivals } = startRouter();
      await answerSession(httpMock, aSessionBody());

      await visit(url);

      await vi.waitFor(() => {
        expect(router.url).toBe(expected);
      });
      expect(arrivals).toEqual([expected]);
    },
  );

  it('attend la session inconnue avant de renvoyer un utilisateur connecté', async () => {
    const { router, httpMock, visit, arrivals, isCheckingGuards } = startRouter();

    const navigation = visit('/connexion');
    await vi.waitFor(() => {
      expect(isCheckingGuards()).toBe(true);
    });
    expect(arrivals).toEqual([]);
    await answerSession(httpMock, aSessionBody());
    await navigation;

    await vi.waitFor(() => {
      expect(router.url).toBe('/');
    });
    expect(arrivals).toEqual(['/']);
  });

  it('attend la session inconnue avant d’ouvrir l’écran à un visiteur anonyme', async () => {
    const { router, httpMock, visit, arrivals, isCheckingGuards } = startRouter();

    const navigation = visit('/connexion');
    await vi.waitFor(() => {
      expect(isCheckingGuards()).toBe(true);
    });
    expect(arrivals).toEqual([]);
    await answerSession(httpMock, null);
    await navigation;

    expect(router.url).toBe('/connexion');
    expect(arrivals).toEqual(['/connexion']);
  });
});
