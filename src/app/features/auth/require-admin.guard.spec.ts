import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { NavigationEnd, Router, provideRouter } from '@angular/router';
import { NotificationStore } from '../../core/notifications/notification-store';
import { requireAdmin } from './require-admin.guard';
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
        { path: 'connexion', children: [] },
        { path: 'compte/securite', children: [] },
        { path: 'admin', canMatch: [requireAdmin], children: [] },
      ]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: AuthGateway, useClass: HttpAuthGateway },
    ],
  });
  const session = TestBed.inject(SessionStore);
  const router = TestBed.inject(Router);
  const httpMock = TestBed.inject(HttpTestingController);
  const arrivals: string[] = [];
  router.events.subscribe((event) => {
    if (event instanceof NavigationEnd) arrivals.push(event.urlAfterRedirects);
  });
  const visit = (url: string) => router.navigateByUrl(url).catch((error: unknown) => error);
  return { session, router, httpMock, arrivals, visit };
};

describe('requireAdmin', () => {
  it('laisse entrer un admin', async () => {
    const { router, httpMock, visit, arrivals } = startRouter();
    await answerSession(httpMock, aSessionBody({ role: 'admin', twoFactorEnabled: true }));

    await visit('/admin');

    expect(router.url).toBe('/admin');
    expect(arrivals).toEqual(['/admin']);
  });

  it('renvoie un admin sans double authentification vers la rubrique Sécurité', async () => {
    const { router, httpMock, visit, arrivals } = startRouter();
    await answerSession(httpMock, aSessionBody({ role: 'admin', twoFactorEnabled: false }));

    await visit('/admin');

    expect(router.url).toBe('/compte/securite');
    expect(arrivals).toEqual(['/compte/securite']);
  });

  it('renvoie un compte user vers l’accueil sans message', async () => {
    const { router, httpMock, visit, arrivals } = startRouter();
    await answerSession(httpMock, aSessionBody({ role: 'user' }));

    await visit('/admin');

    expect(router.url).toBe('/');
    expect(arrivals).toEqual(['/']);
    expect(TestBed.inject(NotificationStore).notices()).toEqual([]);
  });

  it('renvoie un visiteur vers la connexion avec returnUrl=/admin', async () => {
    const { router, httpMock, visit, arrivals } = startRouter();
    await answerSession(httpMock, null);

    await visit('/admin');

    expect(router.url).toBe('/connexion?returnUrl=%2Fadmin');
    expect(arrivals).toEqual(['/connexion?returnUrl=%2Fadmin']);
  });

  it('attend que la session soit connue avant de décider', async () => {
    const { session, httpMock, visit, arrivals } = startRouter();
    const whenKnown = vi.spyOn(session, 'whenKnown');

    const navigation = visit('/admin');
    await vi.waitFor(() => {
      expect(whenKnown).toHaveBeenCalledTimes(1);
    });
    expect(arrivals).toEqual([]);
    await answerSession(httpMock, aSessionBody({ role: 'admin', twoFactorEnabled: true }));
    await navigation;

    expect(arrivals).toEqual(['/admin']);
  });
});
