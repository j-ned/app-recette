import { ApplicationRef, type EnvironmentProviders, type Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import { sessionExpiredInterceptor } from './session-expired.interceptor';
import { appConfig } from '../../../app.config';
import { AuthGateway } from '../domain/auth.gateway';
import { HttpAuthGateway } from './http-auth.gateway';
import { SessionStore } from '../session.store';
import { aSessionBody } from '../testing/session-body.builder';
import { GET_SESSION, refuse } from '../testing/auth-page.harness';
import { NotificationStore } from '../../../core/notifications/notification-store';
import { shownNotices } from '../../../core/notifications/testing/shown-notices';

const problem = (status: number) => ({ type: 'about:blank', title: 'Refus', status });

const WRITES = [
  ['POST', '/api/recipes'],
  ['DELETE', '/api/recipes/r-1'],
  ['POST', '/api/recipes/import-url'],
  ['PUT', '/api/me/favorites/r-1'],
] as const;

type Method = (typeof WRITES)[number][0];

const send = (http: HttpClient, method: Method, url: string) =>
  firstValueFrom(http.request(method, url, { body: {} }));

const signedInWith = async (providers: readonly (Provider | EnvironmentProviders)[]) => {
  TestBed.configureTestingModule({ providers: [...providers] });
  const httpMock = TestBed.inject(HttpTestingController);
  const session = TestBed.inject(SessionStore);
  httpMock.expectOne(GET_SESSION).flush(aSessionBody({ id: 'user-ana' }));
  await TestBed.inject(ApplicationRef).whenStable();
  expect(session.state()).toEqual({ status: 'authenticated', user: aSessionBody().user });
  return { httpMock, session, http: TestBed.inject(HttpClient) };
};

const signedIn = () =>
  signedInWith([
    provideHttpClient(withInterceptors([sessionExpiredInterceptor])),
    provideHttpClientTesting(),
    { provide: AuthGateway, useClass: HttpAuthGateway },
  ]);

describe('sessionExpiredInterceptor', () => {
  it.each(WRITES)(
    'repasse la session en anonyme quand %s %s répond 401, sans autre requête',
    async (method: Method, url: string) => {
      const { httpMock, session, http } = await signedIn();
      const call = send(http, method, url);

      refuse(401, problem(401))(httpMock.expectOne({ method, url }));

      await expect(call).rejects.toMatchObject({ status: 401 });
      expect(session.state()).toEqual({ status: 'anonymous' });
      expect(session.viewerKey()).toBe('anon');
      httpMock.verify();
    },
  );

  it.each([403, 429, 500])(
    'garde la session quand une écriture répond %i',
    async (status: number) => {
      const { httpMock, session, http } = await signedIn();
      const call = send(http, 'POST', '/api/recipes');

      refuse(status, problem(status))(httpMock.expectOne({ method: 'POST', url: '/api/recipes' }));

      await expect(call).rejects.toMatchObject({ status });
      expect(session.viewerKey()).toBe('user-ana');
    },
  );

  it('garde la session quand une route d’authentification répond 401', async () => {
    const { httpMock, session, http } = await signedIn();
    const call = send(http, 'POST', '/api/auth/sign-out');

    refuse(401, problem(401))(httpMock.expectOne({ method: 'POST', url: '/api/auth/sign-out' }));

    await expect(call).rejects.toMatchObject({ status: 401 });
    expect(session.viewerKey()).toBe('user-ana');
    expect(shownNotices(TestBed.inject(NotificationStore))).toEqual([]);
    httpMock.verify();
  });

  it('ne relance pas la lecture de session quand elle répond 401', async () => {
    const { httpMock, session } = await signedIn();
    const refresh = session.refresh();

    refuse(401, problem(401))(httpMock.expectOne(GET_SESSION));
    await refresh;
    await TestBed.inject(ApplicationRef).whenStable();

    expect(session.state()).toEqual({ status: 'anonymous' });
    httpMock.verify();
  });

  it('ignore une 401 hors de l’API', async () => {
    const { httpMock, session, http } = await signedIn();
    const call = firstValueFrom(http.get('/assets/menu.json'));

    refuse(401, null)(httpMock.expectOne('/assets/menu.json'));

    await expect(call).rejects.toMatchObject({ status: 401 });
    expect(session.viewerKey()).toBe('user-ana');
  });

  it('est branché sur le client HTTP de l’application', async () => {
    const { httpMock, session, http } = await signedInWith([
      ...appConfig.providers,
      provideHttpClientTesting(),
    ]);
    const call = send(http, 'POST', '/api/recipes');

    refuse(401, problem(401))(httpMock.expectOne({ method: 'POST', url: '/api/recipes' }));

    await expect(call).rejects.toMatchObject({ status: 401 });
    expect(session.state()).toEqual({ status: 'anonymous' });
  });
});
