import { inputBinding, outputBinding } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpEventType, type HttpRequest, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { type Reply, networkFailure, refuse } from '../../auth/testing/auth-page.harness';
import { ImageEncoder } from '../domain/image-encoder';
import { ImageUploadGateway } from '../domain/image-upload.gateway';
import { HttpImageUploadGateway } from '../infra/http-image-upload.gateway';
import { FakeImageEncoder, aPhotoFile, encodedImage } from '../testing/fake-image-encoder';
import { fakeObjectUrls } from '../testing/object-urls';
import {
  AVAILABILITY,
  REQUEST_TICKET,
  anUploadTicket,
  anyPutToR2,
  toR2,
} from '../testing/upload-http';
import { PhotoUploadField } from './photo-upload-field';

const LABEL = 'Envoyer une photo';
const PREVIEW_ALT = 'Aperçu de la photo choisie';
const UNAVAILABLE = 'L’envoi de photo est indisponible, collez une URL.';
// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;

const enabled =
  (value: boolean): Reply =>
  (req) => {
    req.flush({ enabled: value });
  };

describe('PhotoUploadField', () => {
  let urls: ReturnType<typeof fakeObjectUrls>;

  beforeEach(() => {
    urls = fakeObjectUrls();
  });

  afterEach(() => {
    urls.restore();
  });

  const showField = async (availability: Reply = enabled(true)) => {
    const encoder = new FakeImageEncoder().producing(() => encodedImage(319_488));
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ImageUploadGateway, useClass: HttpImageUploadGateway },
        { provide: ImageEncoder, useValue: encoder },
      ],
    });
    const uploaded = vi.fn<(photo: { uploadId: string; publicUrl: string }) => void>();
    const cleared = vi.fn<() => void>();
    const fixture = TestBed.createComponent(PhotoUploadField, {
      bindings: [
        inputBinding('purpose', () => 'recipe' as const),
        inputBinding('label', () => LABEL),
        outputBinding('uploaded', uploaded),
        outputBinding('cleared', cleared),
      ],
    });
    const httpMock = TestBed.inject(HttpTestingController);
    const pending = (match: typeof AVAILABILITY | ((req: HttpRequest<unknown>) => boolean)) =>
      vi.waitFor(() => {
        TestBed.tick();
        return httpMock.expectOne(match);
      });
    availability(await pending(AVAILABILITY));
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    const view = within(host);
    const choose = (file = aPhotoFile()) => userEvent.upload(view.getByLabelText(LABEL), file);
    return { fixture, host, view, httpMock, pending, encoder, uploaded, cleared, choose };
  };

  type Field = Awaited<ReturnType<typeof showField>>;

  const uploadPhoto = async ({ choose, pending, fixture }: Field) => {
    const ticket = anUploadTicket();
    await choose();
    (await pending(REQUEST_TICKET)).flush(ticket, { status: 201, statusText: 'Created' });
    (await pending(toR2(ticket))).flush(null);
    await fixture.whenStable();
    return ticket;
  };

  it('propose un champ fichier nommé quand l’envoi de photo est disponible', async () => {
    const { view } = await showField();

    expect(view.getByLabelText(LABEL).getAttribute('type')).toBe('file');
    expect(view.queryByText(UNAVAILABLE)).toBeNull();
  });

  it.each<[string, Reply]>([
    ['annoncé indisponible', enabled(false)],
    ['dont la disponibilité ne peut être lue (500)', refuse(500, null)],
    ['dont la disponibilité ne peut être lue (réseau)', networkFailure],
  ])('dit que l’envoi %s est indisponible, sans champ fichier', async (_cas, availability) => {
    const { view } = await showField(availability);

    expect(view.getByText(UNAVAILABLE)).toBeTruthy();
    expect(view.queryByLabelText(LABEL)).toBeNull();
  });

  it('envoie la photo choisie en montrant la progression, puis la rend à l’hôte', async () => {
    const field = await showField();
    const { view, pending, fixture, uploaded } = field;
    const ticket = anUploadTicket();

    await field.choose();
    (await pending(REQUEST_TICKET)).flush(ticket, { status: 201, statusText: 'Created' });
    const put = await pending(toR2(ticket));
    put.event({ type: HttpEventType.UploadProgress, loaded: 134_185, total: 319_488 });
    await fixture.whenStable();
    const bar = view.getByRole('progressbar', { name: 'Envoi de la photo' });
    const progress = bar instanceof HTMLProgressElement ? bar.value : Number.NaN;
    const notYetUploaded = uploaded.mock.calls.length;
    put.flush(null);
    await fixture.whenStable();

    expect(progress).toBe(42);
    expect(notYetUploaded).toBe(0);
    expect(uploaded).toHaveBeenCalledExactlyOnceWith({
      uploadId: ticket.id,
      publicUrl: ticket.publicUrl,
    });
    expect(view.getByRole('img', { name: PREVIEW_ALT }).getAttribute('src')).toBe(
      urls.created.at(-1),
    );
    expect(view.getByText(/^312\s*Ko$/)).toBeTruthy();
  });

  it('annonce une photo trop lourde sans rien envoyer ni rendre à l’hôte', async () => {
    const field = await showField();
    field.encoder.producing(() => encodedImage(1_699_840));

    await field.choose();
    await field.fixture.whenStable();

    await vi.waitFor(() => {
      expect(field.view.getAllByRole('alert').map((a) => a.textContent.trim())).toStrictEqual([
        'Photo trop lourde : 1660 Ko après optimisation, la limite est de 1536 Ko.',
      ]);
    });
    expect(field.httpMock.match(REQUEST_TICKET)).toHaveLength(0);
    expect(field.httpMock.match(anyPutToR2)).toHaveLength(0);
    expect(field.uploaded).not.toHaveBeenCalled();
  });

  it('retire la photo envoyée à la demande et révoque son aperçu', async () => {
    const field = await showField();
    await uploadPhoto(field);
    const preview = field.view.getByRole('img', { name: PREVIEW_ALT }).getAttribute('src');

    await userEvent.click(field.view.getByRole('button', { name: 'Retirer la photo' }));
    await field.fixture.whenStable();

    expect(field.cleared).toHaveBeenCalledOnce();
    expect(field.view.queryByRole('img', { name: PREVIEW_ALT })).toBeNull();
    expect(urls.revoke).toHaveBeenCalledWith(preview);
    expect(field.view.getByLabelText(LABEL)).toBeTruthy();
  });

  it('révoque l’aperçu quand le champ disparaît', async () => {
    const field = await showField();
    await uploadPhoto(field);
    const preview = field.view.getByRole('img', { name: PREVIEW_ALT }).getAttribute('src');

    field.fixture.destroy();

    expect(urls.revoke).toHaveBeenCalledWith(preview);
  });

  it('ne présente aucune violation axe une fois la photo envoyée', async () => {
    const field = await showField();
    await uploadPhoto(field);

    const results = await axe.run(field.host, AXE_OPTIONS);

    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toStrictEqual([]);
  });
});
