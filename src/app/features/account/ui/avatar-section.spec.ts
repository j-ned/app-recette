import { TestBed } from '@angular/core/testing';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { CreateUploadSchema } from '../../../core/models/upload.model';
import { GET_SESSION, type Reply, refuse } from '../../auth/testing/auth-page.harness';
import { aSessionBody } from '../../auth/testing/session-body.builder';
import { ImageEncoder } from '../../uploads/domain/image-encoder';
import {
  FakeImageEncoder,
  aPhotoFile,
  encodedImage,
} from '../../uploads/testing/fake-image-encoder';
import { fakeObjectUrls } from '../../uploads/testing/object-urls';
import {
  AVAILABILITY,
  REQUEST_TICKET,
  anUploadTicket,
  toR2,
  uploadIdOf,
} from '../../uploads/testing/upload-http';
import { openAccountApp } from '../testing/account-app.harness';

const SET_AVATAR = { method: 'PUT', url: '/api/me/avatar' };
const REMOVE_AVATAR = { method: 'DELETE', url: '/api/me/avatar' };
const SECTION = 'Photo de profil';
const PHOTO_FIELD = 'Envoyer une photo de profil';
const REMOVE = 'Retirer ma photo';
const CURRENT_PHOTO = 'Photo de profil actuelle';
const PREVIEW = 'Aperçu de la photo choisie';
const HEADER_PHOTO = 'Photo de profil de Ana Lefèvre';
const AVATAR_BYTES = 40_960;
const UNAVAILABLE = 'L’envoi de photo est indisponible pour le moment.';
const CURRENT = `https://recetteflix.test/photos/avatars/${uploadIdOf(7)}.webp`;
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;

const availability = (enabled: boolean) => ({
  request: AVAILABILITY,
  reply: ((req) => {
    req.flush({ enabled });
  }) satisfies Reply,
});

const noContent: Reply = (req) => {
  req.flush(null, { status: 204, statusText: 'No Content' });
};

const sessionWith =
  (image: string | null): Reply =>
  (req) => {
    req.flush(aSessionBody({ name: 'Ana Lefèvre', image }));
  };

const avatarTicket = () => {
  const id = uploadIdOf(1);
  return anUploadTicket(1, { publicUrl: `https://recetteflix.test/photos/avatars/${id}.webp` });
};

describe('Photo de profil — /compte/informations', () => {
  let urls: ReturnType<typeof fakeObjectUrls>;

  beforeEach(() => {
    urls = fakeObjectUrls();
  });

  afterEach(() => {
    urls.restore();
    localStorage.clear();
    sessionStorage.clear();
  });

  const openPhotoSection = async (image: string | null = null) => {
    const encoder = new FakeImageEncoder().producing(() => encodedImage(AVATAR_BYTES));
    const app = await openAccountApp(
      '/compte/informations',
      aSessionBody({ name: 'Ana Lefèvre', image }),
      [availability(true)],
      [{ provide: ImageEncoder, useValue: encoder }],
    );
    const section = () => within(app.main().getByRole('region', { name: SECTION }));

    const sendPhoto = async () => {
      const ticket = avatarTicket();
      await userEvent.upload(section().getByLabelText(PHOTO_FIELD), aPhotoFile());
      const ticketRequest = await app.pending(REQUEST_TICKET);
      const announced = CreateUploadSchema.parse(ticketRequest.request.body);
      ticketRequest.flush(ticket, { status: 201, statusText: 'Created' });
      const put = await vi.waitFor(() => {
        TestBed.tick();
        return app.httpMock.expectOne(toR2(ticket));
      });
      put.flush(null);
      return { ticket, announced };
    };

    const sectionAlerts = () =>
      section()
        .queryAllByRole('alert')
        .map((alert) => alert.textContent.trim())
        .filter((text) => text.length > 0);

    const headerPhoto = () => app.main().queryByRole('img', { name: HEADER_PHOTO });

    return { ...app, encoder, section, sendPhoto, sectionAlerts, headerPhoto };
  };

  it('montre les initiales sans proposer de retirer une photo absente', async () => {
    const { section } = await openPhotoSection();

    expect(section().getByText('AL')).toBeTruthy();
    expect(section().queryByRole('img', { name: CURRENT_PHOTO })).toBeNull();
    expect(section().queryByRole('button', { name: REMOVE })).toBeNull();
    expect(section().getByLabelText(PHOTO_FIELD).getAttribute('type')).toBe('file');
  });

  it('montre la photo actuelle et propose de la retirer', async () => {
    const { section } = await openPhotoSection(CURRENT);

    expect(section().getByRole('img', { name: CURRENT_PHOTO }).getAttribute('src')).toBe(CURRENT);
    expect(section().getByRole('button', { name: REMOVE })).toBeTruthy();
  });

  describe('ajout', () => {
    it('prépare la photo en carré de 512 pixels et la demande pour un avatar', async () => {
      const app = await openPhotoSection();

      const { announced } = await app.sendPhoto();

      expect(app.encoder.calls.map(({ target }) => [target.fit, target.edge])).toEqual([
        ['square', 512],
      ]);
      expect(announced).toEqual({
        purpose: 'avatar',
        contentType: 'image/webp',
        size: AVATAR_BYTES,
      });
    });

    it('enregistre la photo envoyée, relit la session et annonce la mise à jour', async () => {
      const app = await openPhotoSection();
      const { ticket } = await app.sendPhoto();

      const setAvatar = await app.pending(SET_AVATAR);
      const body: unknown = setAvatar.request.body;
      noContent(setAvatar);
      await app.respond({ request: GET_SESSION, reply: sessionWith(ticket.publicUrl) });

      expect(body).toEqual({ uploadId: ticket.id });
      expect(app.view.getAllByRole('status').map((region) => region.textContent.trim())).toContain(
        'Information : Photo de profil mise à jour.',
      );
      expect(app.headerPhoto()?.getAttribute('src')).toBe(ticket.publicUrl);
      expect(app.section().getByRole('img', { name: CURRENT_PHOTO }).getAttribute('src')).toBe(
        ticket.publicUrl,
      );
      const accountLink = within(app.view.getByRole('banner')).getByRole('link', {
        name: 'Mon compte, Ana Lefèvre',
      });
      expect(accountLink.querySelector('img')?.getAttribute('src')).toBe(ticket.publicUrl);
    });

    it('remet le champ d’envoi à zéro une fois la photo enregistrée', async () => {
      const app = await openPhotoSection();
      const { ticket } = await app.sendPhoto();

      await app.respond(
        { request: SET_AVATAR, reply: noContent },
        { request: GET_SESSION, reply: sessionWith(ticket.publicUrl) },
      );

      expect(app.section().queryByRole('img', { name: PREVIEW })).toBeNull();
      expect(app.section().queryByRole('button', { name: 'Retirer la photo' })).toBeNull();
      expect(app.section().getByLabelText(PHOTO_FIELD).getAttribute('type')).toBe('file');
      expect(
        app
          .section()
          .getAllByRole('img')
          .map((img) => img.getAttribute('src')),
      ).toStrictEqual([ticket.publicUrl]);
    });

    it('affiche dans la section le refus du serveur, sans relire la session ni changer la photo', async () => {
      const app = await openPhotoSection();
      await app.sendPhoto();

      await app.respond({
        request: SET_AVATAR,
        reply: refuse(422, {
          type: 'about:blank',
          title: 'Photo refusée',
          status: 422,
          code: 'UPLOAD_NOT_FOUND',
        }),
      });

      expect(app.sectionAlerts()).toStrictEqual([
        'La photo envoyée n’est plus disponible. Envoyez-la à nouveau.',
      ]);
      expect(app.httpMock.match(GET_SESSION)).toHaveLength(0);
      expect(app.headerPhoto()).toBeNull();
      expect(app.section().getByText('AL')).toBeTruthy();
    });
  });

  it('dit dans la section que l’envoi de photo est indisponible quand l’autorisation est refusée en cours d’envoi', async () => {
    const app = await openPhotoSection();

    await userEvent.upload(app.section().getByLabelText(PHOTO_FIELD), aPhotoFile());
    await app.respond({
      request: REQUEST_TICKET,
      reply: refuse(503, {
        type: 'about:blank',
        title: 'Envoi de photo indisponible',
        status: 503,
        code: 'UPLOADS_UNAVAILABLE',
      }),
    });

    expect(app.sectionAlerts()).toStrictEqual([UNAVAILABLE]);
    expect(app.httpMock.match(SET_AVATAR)).toHaveLength(0);
    expect(app.headerPhoto()).toBeNull();
  });

  describe('retrait', () => {
    it('retire la photo, relit la session et revient aux initiales', async () => {
      const app = await openPhotoSection(CURRENT);

      await userEvent.click(app.section().getByRole('button', { name: REMOVE }));
      await app.respond(
        { request: REMOVE_AVATAR, reply: noContent },
        { request: GET_SESSION, reply: sessionWith(null) },
      );

      expect(app.view.getAllByRole('status').map((region) => region.textContent.trim())).toContain(
        'Information : Photo de profil retirée.',
      );
      expect(app.headerPhoto()).toBeNull();
      expect(app.section().queryByRole('img', { name: CURRENT_PHOTO })).toBeNull();
      expect(app.section().getByText('AL')).toBeTruthy();
      expect(app.section().queryByRole('button', { name: REMOVE })).toBeNull();
    });

    it('place le focus sur le champ d’envoi une fois la photo retirée', async () => {
      const app = await openPhotoSection(CURRENT);

      await userEvent.click(app.section().getByRole('button', { name: REMOVE }));
      await app.respond(
        { request: REMOVE_AVATAR, reply: noContent },
        { request: GET_SESSION, reply: sessionWith(null) },
      );

      expect(document.activeElement).toBe(app.section().getByLabelText(PHOTO_FIELD));
    });

    it('place le focus sur le titre de la section une fois la photo retirée quand l’envoi est indisponible', async () => {
      const app = await openAccountApp(
        '/compte/informations',
        aSessionBody({ name: 'Ana Lefèvre', image: CURRENT }),
        [availability(false)],
      );
      const section = () => within(app.main().getByRole('region', { name: SECTION }));

      await userEvent.click(section().getByRole('button', { name: REMOVE }));
      await app.respond(
        { request: REMOVE_AVATAR, reply: noContent },
        { request: GET_SESSION, reply: sessionWith(null) },
      );

      expect(section().queryByLabelText(PHOTO_FIELD)).toBeNull();
      expect(document.activeElement).toBe(section().getByRole('heading', { name: SECTION }));
    });

    it('n’envoie qu’une demande de retrait quand on clique deux fois de suite', async () => {
      const app = await openPhotoSection(CURRENT);

      await userEvent.dblClick(app.section().getByRole('button', { name: REMOVE }));
      const removal = await app.pending(REMOVE_AVATAR);
      noContent(removal);
      await app.respond({ request: GET_SESSION, reply: sessionWith(null) });
      TestBed.tick();

      expect(removal.request.method).toBe('DELETE');
      expect(app.httpMock.match(REMOVE_AVATAR)).toHaveLength(0);
    });
  });

  it('dit dans la section que l’envoi de photo est indisponible, sans proposer de coller une URL', async () => {
    const app = await openAccountApp(
      '/compte/informations',
      aSessionBody({ name: 'Ana Lefèvre' }),
      [availability(false)],
    );
    const section = within(app.main().getByRole('region', { name: SECTION }));

    expect(section.getByText(UNAVAILABLE)).toBeTruthy();
    expect(section.queryByLabelText(PHOTO_FIELD)).toBeNull();
  });

  it('ne présente aucune violation axe avec une photo et l’envoi disponible', async () => {
    const { root, section } = await openPhotoSection(CURRENT);

    const results = await axe.run(root, AXE_OPTIONS);

    expect(section().getByRole('img', { name: CURRENT_PHOTO })).toBeTruthy();
    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});
