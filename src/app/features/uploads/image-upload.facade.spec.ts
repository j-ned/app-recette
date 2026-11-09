import { EnvironmentInjector, createEnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpEventType, type HttpRequest, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { UploadTicket } from '../../core/models/upload.model';
import { networkFailure, refuse } from '../auth/testing/auth-page.harness';
import { ImageEncoder } from './domain/image-encoder';
import { ImageUploadGateway } from './domain/image-upload.gateway';
import { ImageUploadFacade } from './image-upload.facade';
import { HttpImageUploadGateway } from './infra/http-image-upload.gateway';
import { FakeImageEncoder, aPhotoFile, encodedImage } from './testing/fake-image-encoder';
import { fakeObjectUrls } from './testing/object-urls';
import {
  AVAILABILITY,
  REQUEST_TICKET,
  announcedSize,
  anUploadTicket,
  anyPutToR2,
  toR2,
} from './testing/upload-http';

const RECIPE_LIMIT = 1_572_864;
const problem = (status: number, code: string) => ({
  type: 'about:blank',
  title: 'Refus',
  status,
  code,
});

describe('ImageUploadFacade', () => {
  let encoder: FakeImageEncoder;
  let urls: ReturnType<typeof fakeObjectUrls>;
  let scope: ReturnType<typeof createEnvironmentInjector>;
  let facade: ImageUploadFacade;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    encoder = new FakeImageEncoder();
    urls = fakeObjectUrls();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ImageUploadGateway, useClass: HttpImageUploadGateway },
        { provide: ImageEncoder, useValue: encoder },
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
    scope = createEnvironmentInjector([ImageUploadFacade], TestBed.inject(EnvironmentInjector));
    facade = scope.get(ImageUploadFacade);
  });

  afterEach(() => {
    TestBed.tick();
    for (const req of httpMock.match(AVAILABILITY)) req.flush({ enabled: true });
    httpMock.verify();
    urls.restore();
  });

  const pending = (match: typeof REQUEST_TICKET | ((req: HttpRequest<unknown>) => boolean)) =>
    vi.waitFor(() => {
      TestBed.tick();
      return httpMock.expectOne(match);
    });

  const settled = () =>
    vi.waitFor(() => {
      TestBed.tick();
      expect(['ready', 'failed']).toContain(facade.state().status);
    });

  const uploadThrough = async (ticket: UploadTicket): Promise<void> => {
    (await pending(REQUEST_TICKET)).flush(ticket, { status: 201, statusText: 'Created' });
    (await pending(toR2(ticket))).flush(null);
    await settled();
  };

  const noUploadAttempted = () => ({
    tickets: httpMock.match(REQUEST_TICKET).length,
    puts: httpMock.match(anyPutToR2).length,
  });

  it('part du repos', () => {
    expect(facade.state()).toStrictEqual({ status: 'idle' });
  });

  it('prépare, fait autoriser puis envoie la photo, et la retient une fois reçue', async () => {
    const file = aPhotoFile();
    const encoded = encodedImage(319_488);
    encoder.producing(() => encoded);
    const ticket = anUploadTicket();

    facade.choose(file, 'recipe');
    const whilePreparing = facade.state();
    const ticketRequest = await pending(REQUEST_TICKET);
    ticketRequest.flush(ticket, { status: 201, statusText: 'Created' });
    const put = await pending(toR2(ticket));
    put.event({ type: HttpEventType.UploadProgress, loaded: 0, total: 319_488 });
    TestBed.tick();
    const atStart = facade.state();
    put.event({ type: HttpEventType.UploadProgress, loaded: 159_744, total: 319_488 });
    TestBed.tick();
    const halfway = facade.state();
    put.flush(null);
    await settled();

    expect(whilePreparing).toStrictEqual({ status: 'preparing' });
    expect(encoder.calls).toStrictEqual([
      { file, target: { fit: 'within', edge: 1600, quality: 0.82 } },
    ]);
    expect(ticketRequest.request.body).toStrictEqual({
      purpose: 'recipe',
      contentType: 'image/webp',
      size: 319_488,
    });
    expect(put.request.body).toBe(encoded.blob);
    expect(atStart).toStrictEqual({ status: 'uploading', ratio: 0 });
    expect(halfway).toStrictEqual({ status: 'uploading', ratio: 0.5 });
    const state = facade.state();
    expect(state).toStrictEqual({
      status: 'ready',
      uploadId: ticket.id,
      publicUrl: ticket.publicUrl,
      previewUrl: expect.stringMatching(/^blob:/) as unknown,
      bytes: 319_488,
    });
    expect(urls.created).toContain(state.status === 'ready' ? state.previewUrl : null);
  });

  it('annonce le type rendu par l’encodeur quand le navigateur se replie sur JPEG', async () => {
    encoder.producing(() => encodedImage(402_000, 'image/jpeg'));

    facade.choose(aPhotoFile(), 'recipe');
    const ticketRequest = await pending(REQUEST_TICKET);

    expect(ticketRequest.request.body).toStrictEqual({
      purpose: 'recipe',
      contentType: 'image/jpeg',
      size: 402_000,
    });
    ticketRequest.flush(
      anUploadTicket(1, { headers: { 'content-type': 'image/jpeg', 'if-none-match': '*' } }),
    );
    (await pending(anyPutToR2)).flush(null);
    await settled();
  });

  it('baisse la qualité palier par palier et envoie la première version sous la limite', async () => {
    const sizes = new Map([
      [0.82, 1_900_000],
      [0.72, RECIPE_LIMIT],
      [0.6, 900_000],
    ]);
    encoder.producing((_file, { quality }) => encodedImage(sizes.get(quality) ?? 0));

    facade.choose(aPhotoFile(), 'recipe');
    const ticketRequest = await pending(REQUEST_TICKET);

    expect(encoder.calls.map(({ target }) => target.quality)).toStrictEqual([0.82, 0.72]);
    expect(announcedSize(ticketRequest.request)).toBe(RECIPE_LIMIT);
    ticketRequest.flush(anUploadTicket());
    (await pending(anyPutToR2)).flush(null);
    await settled();
  });

  it('refuse une photo encore trop lourde au dernier palier, sans rien demander au serveur', async () => {
    const sizes = new Map([
      [0.82, 2_400_000],
      [0.72, 1_900_000],
      [0.6, 1_699_840],
    ]);
    encoder.producing((_file, { quality }) => encodedImage(sizes.get(quality) ?? 0));

    facade.choose(aPhotoFile(), 'recipe');
    await settled();

    expect(encoder.calls.map(({ target }) => target.quality)).toStrictEqual([0.82, 0.72, 0.6]);
    expect(facade.state()).toStrictEqual({
      status: 'failed',
      reason: { kind: 'too-large', bytes: 1_699_840, maxBytes: RECIPE_LIMIT },
    });
    expect(noUploadAttempted()).toStrictEqual({ tickets: 0, puts: 0 });
  });

  it('refuse un fichier que le navigateur ne sait pas décoder, sans rien demander au serveur', async () => {
    encoder.producing(() => new Error('decode failed'));

    facade.choose(aPhotoFile('photo.heic'), 'recipe');
    await settled();

    expect(facade.state()).toStrictEqual({ status: 'failed', reason: { kind: 'unreadable' } });
    expect(noUploadAttempted()).toStrictEqual({ tickets: 0, puts: 0 });
  });

  it.each([
    ['503 envoi indisponible', refuse(503, problem(503, 'UPLOADS_UNAVAILABLE')), 'unavailable'],
    [
      '429 trop d’envois en attente',
      refuse(429, problem(429, 'TOO_MANY_PENDING_UPLOADS')),
      'rejected',
    ],
    ['400 refus de la demande', refuse(400, problem(400, 'VALIDATION')), 'rejected'],
    ['panne réseau', networkFailure, 'network'],
  ] as const)(
    'échoue sans envoyer quand l’autorisation est refusée (%s)',
    async (_cas, reply, kind) => {
      facade.choose(aPhotoFile(), 'recipe');
      reply(await pending(REQUEST_TICKET));
      await settled();

      expect(facade.state()).toStrictEqual({ status: 'failed', reason: { kind } });
      expect(httpMock.match(anyPutToR2)).toHaveLength(0);
    },
  );

  it.each([
    ['403 signature expirée', refuse(403, null), 'rejected'],
    ['412 objet déjà déposé', refuse(412, null), 'rejected'],
    ['503 stockage indisponible', refuse(503, null), 'unavailable'],
    ['panne réseau', networkFailure, 'network'],
  ] as const)('échoue quand le stockage refuse le dépôt (%s)', async (_cas, reply, kind) => {
    const ticket = anUploadTicket();

    facade.choose(aPhotoFile(), 'recipe');
    (await pending(REQUEST_TICKET)).flush(ticket);
    reply(await pending(toR2(ticket)));
    await settled();

    expect(facade.state()).toStrictEqual({ status: 'failed', reason: { kind } });
  });

  it('abandonne l’envoi en cours quand une autre photo est choisie', async () => {
    const first = anUploadTicket(1);
    const second = anUploadTicket(2);

    facade.choose(aPhotoFile('premiere.jpg'), 'recipe');
    (await pending(REQUEST_TICKET)).flush(first);
    const firstPut = await pending(toR2(first));
    facade.choose(aPhotoFile('seconde.jpg'), 'recipe');
    await uploadThrough(second);

    expect(firstPut.cancelled).toBe(true);
    expect(facade.state()).toMatchObject({ status: 'ready', uploadId: second.id });
  });

  it('ne retient que la dernière de deux photos choisies coup sur coup', async () => {
    const first = aPhotoFile('premiere.jpg');
    const second = aPhotoFile('seconde.jpg');
    const firstTicket = anUploadTicket(1);
    const secondTicket = anUploadTicket(2);
    encoder.producing((file) => encodedImage(file === first ? 200_000 : 300_000));

    facade.choose(first, 'recipe');
    facade.choose(second, 'recipe');
    const secondPut = await vi.waitFor(() => {
      TestBed.tick();
      for (const req of httpMock.match(REQUEST_TICKET)) {
        req.flush(announcedSize(req.request) === 200_000 ? firstTicket : secondTicket);
      }
      return httpMock.expectOne(toR2(secondTicket));
    });
    secondPut.flush(null);
    await settled();
    TestBed.tick();

    expect(facade.state()).toMatchObject({
      status: 'ready',
      uploadId: secondTicket.id,
      bytes: 300_000,
    });
    expect(httpMock.match(toR2(firstTicket)).every((req) => req.cancelled)).toBe(true);
  });

  describe('URL blob de l’aperçu', () => {
    const readyPreview = (): string => {
      const state = facade.state();
      if (state.status !== 'ready') throw new Error(`photo non prête : ${state.status}`);
      return state.previewUrl;
    };

    it('révoque l’aperçu remplacé et garde celui de la nouvelle photo', async () => {
      facade.choose(aPhotoFile('premiere.jpg'), 'recipe');
      await uploadThrough(anUploadTicket(1));
      const replaced = readyPreview();

      facade.choose(aPhotoFile('seconde.jpg'), 'recipe');
      await uploadThrough(anUploadTicket(2));
      const current = readyPreview();

      expect(current).not.toBe(replaced);
      expect(urls.revoke).toHaveBeenCalledWith(replaced);
      expect(urls.revoke).not.toHaveBeenCalledWith(current);
      const revoked = urls.revoke.mock.calls.map(([url]) => url);
      expect(urls.created.filter((url) => url !== current && !revoked.includes(url))).toStrictEqual(
        [],
      );
    });

    it('révoque l’aperçu quand on retire la photo', async () => {
      facade.choose(aPhotoFile(), 'recipe');
      await uploadThrough(anUploadTicket());
      const preview = readyPreview();

      facade.reset();

      expect(facade.state()).toStrictEqual({ status: 'idle' });
      expect(urls.revoke).toHaveBeenCalledWith(preview);
    });

    it('révoque toutes les URL créées à la destruction de son hôte', async () => {
      facade.choose(aPhotoFile(), 'recipe');
      await uploadThrough(anUploadTicket());
      const preview = readyPreview();

      scope.destroy();

      expect(urls.revoke).toHaveBeenCalledWith(preview);
      const revoked = urls.revoke.mock.calls.map(([url]) => url);
      expect(urls.created.filter((url) => !revoked.includes(url))).toStrictEqual([]);
    });
  });
});
