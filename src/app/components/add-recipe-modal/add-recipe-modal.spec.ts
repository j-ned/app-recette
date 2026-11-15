import { TestBed } from '@angular/core/testing';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import * as z from 'zod';
import { CreateRecipeSchema } from '../../core/models/recipe.model';
import { openAccountApp } from '../../features/account/testing/account-app.harness';
import { type Reply, refuse } from '../../features/auth/testing/auth-page.harness';
import { aSessionBody } from '../../features/auth/testing/session-body.builder';
import { toastStackOf } from '../../core/notifications/testing/toast-stack';
import type { ExpectedRequest } from '../../features/account/testing/account-app.harness';
import {
  aGroupSummary,
  groupProblem,
  groupsList,
  isGroupsRead,
} from '../../features/groups/testing/groups-http';
import {
  FAMILLE_MARTIN,
  aCreateRecipeInput,
  aGroupRecipe,
  aRecipe,
} from '../../features/recipes/testing/recipe.builder';
import { CREATE, IMPORT } from '../../features/recipes/testing/write-failures';
import { ImageEncoder } from '../../features/uploads/domain/image-encoder';
import {
  FakeImageEncoder,
  aPhotoFile,
  encodedImage,
} from '../../features/uploads/testing/fake-image-encoder';
import { fakeObjectUrls } from '../../features/uploads/testing/object-urls';
import {
  AVAILABILITY,
  REQUEST_TICKET,
  anUploadTicket,
  toR2,
} from '../../features/uploads/testing/upload-http';

const STUDIO = /RECETTEFLIX\s+STUDIO/;
const MARMITON_SAMPLE = 'Tarte aux poireaux & lardons (Marmiton)';
const PHOTO_FIELD = 'Envoyer une photo';
const URL_FIELD = "URL de l'image (haute résolution) *";
const UNAVAILABLE = 'L’envoi de photo est indisponible, collez une URL.';
const EXTERNAL_URL = 'https://images.example.org/tarte-aux-poireaux.jpg';
const IMPORTED =
  'Recette « Tarte aux poireaux de Mamie » importée : 1 ingrédient, 1 étape. Vérifiez-la puis enregistrez-la.';

const availability = (enabled: boolean) => ({
  request: AVAILABILITY,
  reply: ((req) => {
    req.flush({ enabled });
  }) satisfies Reply,
});

describe('Fenêtre d’ajout — photo envoyée', () => {
  let urls: ReturnType<typeof fakeObjectUrls>;

  beforeEach(() => {
    urls = fakeObjectUrls();
  });

  afterEach(() => {
    urls.restore();
    localStorage.clear();
    sessionStorage.clear();
  });

  const openStudio = async (uploadsEnabled = true) => {
    const encoder = new FakeImageEncoder().producing(() => encodedImage(319_488));
    const app = await openAccountApp(
      '/recettes/nouvelle',
      aSessionBody(),
      [availability(uploadsEnabled)],
      [{ provide: ImageEncoder, useValue: encoder }],
    );
    const dialog = within(app.view.getByRole('dialog', { name: STUDIO }));

    const importSample = async (): Promise<void> => {
      await userEvent.click(dialog.getByRole('button', { name: MARMITON_SAMPLE }));
      await app.answer({
        request: IMPORT,
        reply: (req) => {
          req.flush(aCreateRecipeInput({ title: 'Tarte aux poireaux de Mamie' }));
        },
      });
      await app.settle();
    };

    const sendPhoto = async () => {
      const ticket = anUploadTicket();
      await userEvent.upload(dialog.getByLabelText(PHOTO_FIELD), aPhotoFile());
      await app.answer({
        request: REQUEST_TICKET,
        reply: (req) => {
          req.flush(ticket, { status: 201, statusText: 'Created' });
        },
      });
      const put = await vi.waitFor(() => {
        TestBed.tick();
        return app.httpMock.expectOne(toR2(ticket));
      });
      put.flush(null);
      await app.settle();
      return ticket;
    };

    const publish = async () => {
      await userEvent.click(dialog.getByRole('button', { name: 'Publier sur RecetteFlix' }));
      return app.pending(CREATE);
    };

    const announced = (role: 'alert' | 'status') =>
      app.view
        .queryAllByRole(role)
        .map((region) => region.textContent.trim())
        .filter((text) => text.length > 0);
    const alerts = () => announced('alert');
    const statuses = () => announced('status');

    return { ...app, dialog, importSample, sendPhoto, publish, alerts, statuses };
  };

  it('annonce l’import réussi par une seule notification, hors de la fenêtre', async () => {
    const studio = await openStudio();

    await studio.importSample();

    const toast = within(studio.view.getByRole('list', { name: 'Notifications' }));
    expect(studio.statuses()).toStrictEqual([`Succès : ${IMPORTED}`]);
    expect(
      toast.getAllByRole('listitem').map((item) => item.textContent.replace(/\s+/g, ' ').trim()),
    ).toEqual([`Succès : ${IMPORTED}`]);
    expect(
      studio.dialog.queryAllByText(/Tarte aux poireaux de Mamie/).map((node) => node.textContent),
    ).toEqual([]);
    expect(studio.dialog.getByLabelText('Titre de la recette *')).toHaveProperty(
      'value',
      'Tarte aux poireaux de Mamie',
    );
  });

  it('publie la recette avec l’adresse définitive de la photo envoyée', async () => {
    const studio = await openStudio();
    await studio.importSample();
    const ticket = await studio.sendPhoto();

    const creation = await studio.publish();

    expect(CreateRecipeSchema.parse(creation.request.body).imageUrl).toBe(ticket.publicUrl);
    creation.flush(aRecipe({ id: 'r-photo', imageUrl: ticket.publicUrl }), {
      status: 201,
      statusText: 'Created',
    });
    await studio.settle();
  });

  it('montre l’aperçu local de la photo, jamais son adresse définitive avant publication', async () => {
    const studio = await openStudio();
    await studio.importSample();
    const ticket = await studio.sendPhoto();

    const sources = studio.dialog.queryAllByRole('img').map((img) => img.getAttribute('src'));

    expect(sources).toContain(urls.created.at(-1));
    expect(sources).not.toContain(ticket.publicUrl);
  });

  it('publie l’adresse saisie à la main à la place de la photo envoyée', async () => {
    const studio = await openStudio();
    await studio.importSample();
    await studio.sendPhoto();
    const urlField = studio.dialog.getByLabelText(URL_FIELD);

    await userEvent.clear(urlField);
    await userEvent.type(urlField, EXTERNAL_URL);
    const creation = await studio.publish();

    expect(CreateRecipeSchema.parse(creation.request.body).imageUrl).toBe(EXTERNAL_URL);
    creation.flush(aRecipe({ id: 'r-url', imageUrl: EXTERNAL_URL }), {
      status: 201,
      statusText: 'Created',
    });
    await studio.settle();
  });

  it('vide l’adresse de l’image quand on retire la photo envoyée', async () => {
    const studio = await openStudio();
    await studio.importSample();
    await studio.sendPhoto();

    await userEvent.click(studio.dialog.getByRole('button', { name: 'Retirer la photo' }));
    await studio.settle();

    expect(studio.dialog.getByLabelText(URL_FIELD)).toHaveProperty('value', '');
  });

  it('garde l’adresse saisie à la main quand on retire ensuite la photo envoyée', async () => {
    const studio = await openStudio();
    await studio.importSample();
    await studio.sendPhoto();
    const urlField = studio.dialog.getByLabelText(URL_FIELD);
    await userEvent.clear(urlField);
    await userEvent.type(urlField, EXTERNAL_URL);

    await userEvent.click(studio.dialog.getByRole('button', { name: 'Retirer la photo' }));
    await studio.settle();

    expect(studio.dialog.getByLabelText(URL_FIELD)).toHaveProperty('value', EXTERNAL_URL);
  });

  it('garde la saisie d’adresse seule quand l’envoi de photo est indisponible', async () => {
    const studio = await openStudio(false);

    expect(studio.dialog.getByText(UNAVAILABLE)).toBeTruthy();
    expect(studio.dialog.queryByLabelText(PHOTO_FIELD)).toBeNull();
    expect(studio.dialog.getByLabelText(URL_FIELD)).toBeTruthy();
  });

  it('propose de coller une URL quand l’autorisation d’envoi est refusée en cours d’envoi', async () => {
    const studio = await openStudio();

    await userEvent.upload(studio.dialog.getByLabelText(PHOTO_FIELD), aPhotoFile());
    await studio.answer({
      request: REQUEST_TICKET,
      reply: refuse(503, {
        type: 'about:blank',
        title: 'Envoi de photo indisponible',
        status: 503,
        code: 'UPLOADS_UNAVAILABLE',
      }),
    });
    await studio.settle();

    expect(studio.alerts()).toStrictEqual([UNAVAILABLE]);
    expect(studio.dialog.getByLabelText(URL_FIELD)).toBeTruthy();
  });

  const refusePhoto = async (code: string) => {
    const studio = await openStudio();
    await studio.importSample();
    await studio.sendPhoto();

    const creation = await studio.publish();
    refuse(422, { type: 'about:blank', title: 'Photo refusée', status: 422, code })(creation);
    await studio.settle();
    return studio;
  };

  const expectFormKept = (studio: Awaited<ReturnType<typeof openStudio>>) => {
    expect(studio.view.getByRole('dialog', { name: STUDIO })).toBeTruthy();
    expect(studio.dialog.getByLabelText('Titre de la recette *')).toHaveProperty(
      'value',
      'Tarte aux poireaux de Mamie',
    );
  };

  it('signale en erreur une photo reçue différente de celle envoyée et garde la fenêtre remplie', async () => {
    const studio = await refusePhoto('IMAGE_TOO_LARGE');

    expect(studio.alerts()).toStrictEqual([
      'Erreur : La photo reçue ne correspond pas à celle envoyée.',
    ]);
    expectFormKept(studio);
  });

  it.each([
    ['IMAGE_REJECTED', 'La photo a été refusée : ce n’est pas une image JPEG ou WebP valide.'],
    ['UPLOAD_NOT_FOUND', 'La photo envoyée n’est plus disponible. Envoyez-la à nouveau.'],
    ['UPLOAD_INCOMPLETE', 'La photo n’a pas fini d’arriver. Réessayez dans un instant.'],
  ])(
    'avertit poliment du refus %s de la photo et garde la fenêtre remplie',
    async (code: string, message: string) => {
      const studio = await refusePhoto(code);

      expect(studio.statuses()).toStrictEqual([`Avertissement : ${message}`]);
      expect(studio.alerts()).toStrictEqual([]);
      expectFormKept(studio);
    },
  );
});

const VISIBLE_TO = 'Visible par';
const SAMPLE_TITLE = 'Tarte aux poireaux de Mamie';
const GROUPS_READ_FAILURE = 'Vos groupes n’ont pas pu être chargés.';
const FAMILLE = aGroupSummary({ id: FAMILLE_MARTIN.id, name: FAMILLE_MARTIN.name });
const COUSINS = aGroupSummary({
  id: '0b7d3c1a-5e6f-4a7b-9c8d-1e2f3a4b5c6d',
  name: 'Les cousins',
  role: 'member',
});
// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;

const sentVisibleTo = (body: unknown): unknown =>
  z.object({ visibleTo: z.unknown() }).parse(body).visibleTo;

const normalized = (element: Element): string => element.textContent.replace(/\s+/g, ' ').trim();

describe('Fenêtre d’ajout — visible par', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  const openStudioWithGroups = async (groupsRead: ExpectedRequest) => {
    const app = await openAccountApp('/recettes/nouvelle', aSessionBody(), [
      availability(false),
      groupsRead,
    ]);
    const studio = () => app.view.getByRole('dialog', { name: STUDIO });
    const dialog = within(studio());
    const visibleTo = () => dialog.getByRole('combobox', { name: VISIBLE_TO });
    const options = () => within(visibleTo()).getAllByRole('option').map(normalized);
    const selected = () =>
      Array.from((visibleTo() as HTMLSelectElement).selectedOptions).map(normalized);

    const fillFromSample = async (): Promise<void> => {
      await userEvent.click(dialog.getByRole('button', { name: MARMITON_SAMPLE }));
      await app.answer({
        request: IMPORT,
        reply: (req) => {
          req.flush(aCreateRecipeInput({ title: SAMPLE_TITLE }));
        },
      });
      await app.settle();
    };
    const choose = async (name: string): Promise<void> => {
      await userEvent.selectOptions(visibleTo(), within(visibleTo()).getByRole('option', { name }));
    };
    const publish = async () => {
      await userEvent.click(dialog.getByRole('button', { name: 'Publier sur RecetteFlix' }));
      return app.pending(CREATE);
    };
    const announced = (role: 'alert' | 'status') =>
      app.view
        .queryAllByRole(role)
        .map((region) => region.textContent.trim())
        .filter((text) => text.length > 0);

    return {
      ...app,
      studio,
      dialog,
      visibleTo,
      options,
      selected,
      fillFromSample,
      choose,
      publish,
      alerts: () => announced('alert'),
      statuses: () => announced('status'),
    };
  };

  it('propose « Tout le monde » par défaut, puis les groupes de la personne connectée', async () => {
    const studio = await openStudioWithGroups(groupsList([COUSINS, FAMILLE]));

    expect(studio.options()).toEqual(['Tout le monde', 'Famille Martin', 'Les cousins']);
    expect(studio.selected()).toEqual(['Tout le monde']);
  });

  it('publie par défaut une recette visible de tout le monde', async () => {
    const studio = await openStudioWithGroups(groupsList([FAMILLE]));
    await studio.fillFromSample();

    const creation = await studio.publish();

    expect(sentVisibleTo(creation.request.body)).toEqual({ kind: 'public' });
    expect(CreateRecipeSchema.parse(creation.request.body).title).toBe(SAMPLE_TITLE);
    creation.flush(aRecipe({ id: 'r-publique', title: SAMPLE_TITLE }), {
      status: 201,
      statusText: 'Created',
    });
    await studio.settle();
  });

  it('partage la recette avec le groupe choisi, l’annonce et ferme la fenêtre', async () => {
    const studio = await openStudioWithGroups(groupsList([COUSINS, FAMILLE]));
    await studio.fillFromSample();
    await studio.choose('Famille Martin');

    const creation = await studio.publish();
    const sent = sentVisibleTo(creation.request.body);
    creation.flush(aGroupRecipe(FAMILLE_MARTIN, { id: 'r-groupe', title: SAMPLE_TITLE }), {
      status: 201,
      statusText: 'Created',
    });
    await studio.settle();

    expect(sent).toEqual({ kind: 'group', groupId: FAMILLE_MARTIN.id });
    expect(studio.statuses()).toStrictEqual([
      `Succès : Recette « ${SAMPLE_TITLE} » partagée avec « Famille Martin ».`,
    ]);
    expect(studio.view.queryByRole('dialog', { name: STUDIO })).toBeNull();
    expect(studio.router.url).toBe('/');
  });

  it('signale un groupe devenu indisponible et garde la fenêtre remplie, groupe compris', async () => {
    const studio = await openStudioWithGroups(groupsList([COUSINS, FAMILLE]));
    await studio.fillFromSample();
    await studio.choose('Famille Martin');

    const creation = await studio.publish();
    groupProblem(422, 'GROUP_UNAVAILABLE', 'Groupe indisponible')(creation);
    await studio.settle();

    expect(studio.alerts()).toStrictEqual(['Erreur : Ce groupe n’est plus disponible.']);
    expect(studio.statuses()).toStrictEqual([`Succès : ${IMPORTED}`]);
    expect(studio.studio()).toBeTruthy();
    expect(studio.dialog.getByLabelText('Titre de la recette *')).toHaveProperty(
      'value',
      SAMPLE_TITLE,
    );
    expect(studio.selected()).toEqual(['Famille Martin']);
    expect(studio.router.url).toBe('/recettes/nouvelle');
  });

  it('publie pour tout le monde quand les groupes n’ont pas pu être lus, sans notification', async () => {
    const studio = await openStudioWithGroups({
      request: isGroupsRead,
      reply: groupProblem(500, 'INTERNAL', 'Erreur interne'),
    });

    expect(studio.options()).toEqual(['Tout le monde']);
    expect(studio.dialog.getByText(GROUPS_READ_FAILURE)).toBeTruthy();
    expect(toastStackOf(studio.root).queryByRole('list', { name: 'Notifications' })).toBeNull();

    await studio.fillFromSample();
    const creation = await studio.publish();

    expect(sentVisibleTo(creation.request.body)).toEqual({ kind: 'public' });
    creation.flush(aRecipe({ id: 'r-publique', title: SAMPLE_TITLE }), {
      status: 201,
      statusText: 'Created',
    });
    await studio.settle();
  });

  it.each([
    ['avec des groupes', groupsList([COUSINS, FAMILLE])],
    ['sans groupe', groupsList([])],
    [
      'quand la lecture des groupes échoue',
      { request: isGroupsRead, reply: groupProblem(500, 'INTERNAL', 'Erreur interne') },
    ],
  ])(
    'ne présente aucune violation WCAG 2.2 AA détectable par axe %s',
    async (_case: string, groupsRead: ExpectedRequest) => {
      const studio = await openStudioWithGroups(groupsRead);

      const results = await axe.run(studio.studio(), AXE_OPTIONS);

      expect(studio.visibleTo()).toBeTruthy();
      expect(
        results.violations.map(
          (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
        ),
      ).toEqual([]);
    },
  );
});
