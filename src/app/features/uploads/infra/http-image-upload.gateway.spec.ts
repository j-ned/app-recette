import { TestBed } from '@angular/core/testing';
import {
  HttpErrorResponse,
  HttpEventType,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom, toArray } from 'rxjs';
import { ZodError } from 'zod';
import type { CreateUploadInput } from '../../../core/models/upload.model';
import { AuthGateway } from '../../auth/domain/auth.gateway';
import { HttpAuthGateway } from '../../auth/infra/http-auth.gateway';
import { sessionExpiredInterceptor } from '../../auth/infra/session-expired.interceptor';
import { SessionStore } from '../../auth/session.store';
import { answerSession, refuse } from '../../auth/testing/auth-page.harness';
import { aSessionBody } from '../../auth/testing/session-body.builder';
import { ImageUploadGateway } from '../domain/image-upload.gateway';
import { AVAILABILITY, REQUEST_TICKET, anUploadTicket, toR2 } from '../testing/upload-http';
import { HttpImageUploadGateway } from './http-image-upload.gateway';

const RECIPE_PHOTO: CreateUploadInput = {
  purpose: 'recipe',
  contentType: 'image/webp',
  size: 319_488,
};

describe('HttpImageUploadGateway', () => {
  let gateway: ImageUploadGateway;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([sessionExpiredInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthGateway, useClass: HttpAuthGateway },
        { provide: ImageUploadGateway, useClass: HttpImageUploadGateway },
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
    TestBed.inject(SessionStore);
    await answerSession(httpMock, aSessionBody());
    gateway = TestBed.inject(ImageUploadGateway);
  });

  afterEach(() => {
    httpMock.verify();
  });

  describe('disponibilité', () => {
    it.each([true, false])(
      'rend la disponibilité annoncée par le serveur (%s)',
      async (enabled) => {
        const result = firstValueFrom(gateway.availability());

        httpMock.expectOne(AVAILABILITY).flush({ enabled });

        await expect(result).resolves.toStrictEqual({ enabled });
      },
    );

    it('rejette une réponse de disponibilité hors contrat', async () => {
      const result = firstValueFrom(gateway.availability());

      httpMock.expectOne(AVAILABILITY).flush({ enabled: 'oui' });

      await expect(result).rejects.toBeInstanceOf(ZodError);
    });
  });

  describe('autorisation d’envoi', () => {
    it('demande une autorisation pour l’usage, le type et le poids annoncés', async () => {
      const ticket = anUploadTicket();
      const result = firstValueFrom(gateway.requestTicket(RECIPE_PHOTO));

      const req = httpMock.expectOne(REQUEST_TICKET);
      req.flush(ticket, { status: 201, statusText: 'Created' });

      expect(req.request.body).toStrictEqual(RECIPE_PHOTO);
      await expect(result).resolves.toStrictEqual(ticket);
    });

    it.each([
      ['une adresse d’envoi en http', { uploadUrl: 'http://r2.example/tmp/x' }],
      ['un identifiant qui n’est pas un uuid', { id: 'tmp-1' }],
      [
        'des en-têtes en trop',
        { headers: { 'content-type': 'image/webp', 'if-none-match': '*', cookie: 'a=b' } },
      ],
      ['une adresse publique manquante', { publicUrl: undefined }],
    ])('rejette une autorisation avec %s', async (_cas, altered: object) => {
      const result = firstValueFrom(gateway.requestTicket(RECIPE_PHOTO));

      httpMock.expectOne(REQUEST_TICKET).flush({ ...anUploadTicket(), ...altered });

      await expect(result).rejects.toBeInstanceOf(ZodError);
    });

    it('propage le refus du serveur', async () => {
      const result = firstValueFrom(gateway.requestTicket(RECIPE_PHOTO));

      refuse(503, {
        type: 'about:blank',
        title: 'Indisponible',
        status: 503,
        code: 'UPLOADS_UNAVAILABLE',
      })(httpMock.expectOne(REQUEST_TICKET));

      await expect(result).rejects.toMatchObject({ status: 503 });
    });
  });

  describe('envoi vers le stockage', () => {
    const photo = new Blob([new Uint8Array(319_488)], { type: 'image/webp' });

    it('dépose la photo à l’adresse du ticket, avec ses seuls en-têtes signés et sans cookie', () => {
      const ticket = anUploadTicket();
      const subscription = gateway.send(ticket, photo).subscribe();

      const req = httpMock.expectOne(toR2(ticket));

      expect(req.request.method).toBe('PUT');
      expect(req.request.body).toBe(photo);
      expect(req.request.withCredentials).toBe(false);
      expect(
        req.request.headers
          .keys()
          .map((name) => name.toLowerCase())
          .sort(),
      ).toStrictEqual(['content-type', 'if-none-match']);
      expect(req.request.headers.get('content-type')).toBe('image/webp');
      expect(req.request.headers.get('if-none-match')).toBe('*');
      subscription.unsubscribe();
    });

    it('suit la progression de l’envoi jusqu’à la photo reçue', async () => {
      const ticket = anUploadTicket();
      const events = firstValueFrom(gateway.send(ticket, photo).pipe(toArray()));

      const req = httpMock.expectOne(toR2(ticket));
      req.event({ type: HttpEventType.UploadProgress, loaded: 0, total: 319_488 });
      req.event({ type: HttpEventType.UploadProgress, loaded: 159_744, total: 319_488 });
      req.flush(null);

      expect(req.request.reportUploadProgress).toBe(true);
      await expect(events).resolves.toStrictEqual([
        { kind: 'progress', ratio: 0 },
        { kind: 'progress', ratio: 0.5 },
        { kind: 'sent' },
      ]);
    });

    it('propage le refus du stockage sans tenir la session pour expirée', async () => {
      const ticket = anUploadTicket();
      const result = firstValueFrom(gateway.send(ticket, photo));

      refuse(401, null)(httpMock.expectOne(toR2(ticket)));

      await expect(result).rejects.toBeInstanceOf(HttpErrorResponse);
      await expect(result).rejects.toMatchObject({ status: 401 });
      expect(TestBed.inject(SessionStore).state().status).toBe('authenticated');
    });
  });
});
