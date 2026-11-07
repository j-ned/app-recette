import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import { ZodError } from 'zod';
import { HttpAuthGateway } from './http-auth.gateway';
import { aSessionBody } from '../testing/session-body.builder';

describe('HttpAuthGateway', () => {
  let gateway: HttpAuthGateway;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), HttpAuthGateway],
    });
    gateway = TestBed.inject(HttpAuthGateway);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  describe('getSession', () => {
    it('lit la session par GET /api/auth/get-session et ne garde aucun jeton', async () => {
      const result = firstValueFrom(gateway.getSession());
      const body = aSessionBody();

      httpMock
        .expectOne({ method: 'GET', url: '/api/auth/get-session' })
        .flush({ ...body, session: { ...body.session, token: 'jeton-secret' } });

      expect(await result).toEqual(body);
    });

    it('renvoie null sans session', async () => {
      const result = firstValueFrom(gateway.getSession());

      httpMock.expectOne({ method: 'GET', url: '/api/auth/get-session' }).flush(null);

      expect(await result).toBeNull();
    });

    it('rejette une réponse non conforme au schéma de session', async () => {
      const result = firstValueFrom(gateway.getSession());

      httpMock
        .expectOne({ method: 'GET', url: '/api/auth/get-session' })
        .flush({ user: { id: 'user-ana' }, session: {} });

      await expect(result).rejects.toBeInstanceOf(ZodError);
    });
  });

  describe('signOut', () => {
    it('ferme la session par POST /api/auth/sign-out avec un corps JSON vide', async () => {
      const result = firstValueFrom(gateway.signOut(), { defaultValue: undefined });

      const req = httpMock.expectOne({ method: 'POST', url: '/api/auth/sign-out' });
      expect(req.request.body).toEqual({});
      req.flush({ success: true });

      await expect(result).resolves.toBeUndefined();
    });

    it('propage le refus du serveur', async () => {
      const result = firstValueFrom(gateway.signOut(), { defaultValue: undefined });

      httpMock
        .expectOne({ method: 'POST', url: '/api/auth/sign-out' })
        .flush(null, { status: 500, statusText: 'Internal Server Error' });

      await expect(result).rejects.toMatchObject({ status: 500 });
    });
  });
});
