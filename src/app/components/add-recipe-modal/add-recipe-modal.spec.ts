import { Location, PlatformNavigation } from '@angular/common';
import type { HttpRequest } from '@angular/common/http';
import type { EnvironmentProviders, Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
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
  aGroupDetail,
  aGroupSummary,
  groupProblem,
  groupsList,
  isGroupRead,
  isGroupsRead,
  serveJson,
} from '../../features/groups/testing/groups-http';
import {
  FAMILLE_MARTIN,
  aCreateRecipeInput,
  aGroupRecipe,
  aRecipe,
} from '../../features/recipes/testing/recipe.builder';
import { recordRequests } from '../../features/groups/testing/group-page.harness';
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

  describe('import par-dessus une saisie', () => {
    const TITLE = 'Titre de la recette *';
    const QUESTION = { name: 'Remplacer votre saisie ?' };
    const importOver = async () => {
      const studio = await openStudio();
      const title = studio.dialog.getByLabelText<HTMLInputElement>(TITLE);
      await userEvent.type(title, 'Gratin de Mamie');
      await userEvent.click(studio.dialog.getByRole('button', { name: MARMITON_SAMPLE }));
      await studio.settle();
      const question = within(await studio.view.findByRole('alertdialog', QUESTION));
      return { studio, title, question };
    };

    it('garde la saisie et n’importe rien quand on refuse', async () => {
      const { studio, title, question } = await importOver();

      await userEvent.click(question.getByRole('button', { name: 'Annuler' }));
      await studio.settle();

      studio.httpMock.expectNone(IMPORT);
      expect(title.value).toBe('Gratin de Mamie');
    });

    it('remplace la saisie une fois confirmé', async () => {
      const { studio, title, question } = await importOver();

      await userEvent.click(question.getByRole('button', { name: 'Remplacer' }));
      await studio.answer({
        request: IMPORT,
        reply: (req) => {
          req.flush(aCreateRecipeInput({ title: 'Tarte aux poireaux de Mamie' }));
        },
      });
      await studio.settle();

      expect(title.value).toBe('Tarte aux poireaux de Mamie');
    });

    it('enchaîne deux imports sans question tant que rien n’a été retouché', async () => {
      const studio = await openStudio();

      await studio.importSample();
      await studio.importSample();

      expect(studio.view.queryByRole('alertdialog', QUESTION)).toBeNull();
    });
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

const STUDIO_URL = '/recettes/nouvelle';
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

  const withStudio = (app: Awaited<ReturnType<typeof openAccountApp>>) => {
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

  const openStudioWithGroups = async (
    groupsRead: ExpectedRequest,
    url = STUDIO_URL,
    providers: readonly (Provider | EnvironmentProviders)[] = [],
  ) =>
    withStudio(
      await openAccountApp(url, aSessionBody(), [availability(false), groupsRead], providers),
    );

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

  describe('groupe proposé par l’adresse', () => {
    const OTHER_GROUP_ID = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
    const studioFor = (groupe: string) => `${STUDIO_URL}?groupe=${encodeURIComponent(groupe)}`;
    const addressBar = () => TestBed.inject(Location).path(true);
    const groupRequestsIn = (sent: readonly HttpRequest<unknown>[]): string[] =>
      sent
        .filter((req) =>
          new URL(req.urlWithParams, 'http://localhost').pathname.startsWith('/api/groups'),
        )
        .map((req) => `${req.method} ${req.urlWithParams}`);
    const notifications = (studio: { root: HTMLElement }) =>
      toastStackOf(studio.root).queryByRole('list', { name: 'Notifications' });

    it('choisit d’avance le groupe transmis, une fois les groupes de la personne lus', async () => {
      const studio = await openStudioWithGroups(
        groupsList([COUSINS, FAMILLE]),
        studioFor(FAMILLE_MARTIN.id),
      );

      expect(studio.options()).toEqual(['Tout le monde', 'Famille Martin', 'Les cousins']);
      expect(studio.selected()).toEqual(['Famille Martin']);
      expect(addressBar()).toBe(studioFor(FAMILLE_MARTIN.id));
    });

    it('partage la recette avec le groupe transmis sans autre choix de la personne', async () => {
      const studio = await openStudioWithGroups(
        groupsList([COUSINS, FAMILLE]),
        studioFor(FAMILLE_MARTIN.id),
      );
      await studio.fillFromSample();

      const creation = await studio.publish();
      const sent = sentVisibleTo(creation.request.body);
      creation.flush(aGroupRecipe(FAMILLE_MARTIN, { id: 'r-groupe', title: SAMPLE_TITLE }), {
        status: 201,
        statusText: 'Created',
      });
      await studio.settle();

      expect(sent).toEqual({ kind: 'group', groupId: FAMILLE_MARTIN.id });
    });

    it('laisse la personne choisir un autre groupe que celui transmis', async () => {
      const studio = await openStudioWithGroups(
        groupsList([COUSINS, FAMILLE]),
        studioFor(FAMILLE_MARTIN.id),
      );
      const proposed = studio.selected();
      await studio.fillFromSample();
      await studio.choose('Les cousins');

      const creation = await studio.publish();
      const sent = sentVisibleTo(creation.request.body);
      creation.flush(aGroupRecipe(FAMILLE_MARTIN, { id: 'r-groupe', title: SAMPLE_TITLE }), {
        status: 201,
        statusText: 'Created',
      });
      await studio.settle();

      expect(proposed).toEqual(['Famille Martin']);
      expect(sent).toEqual({ kind: 'group', groupId: COUSINS.id });
    });

    it('garde « Tout le monde » choisi par la personne au lieu du groupe transmis', async () => {
      const studio = await openStudioWithGroups(
        groupsList([COUSINS, FAMILLE]),
        studioFor(FAMILLE_MARTIN.id),
      );
      const proposed = studio.selected();
      await studio.choose('Tout le monde');
      await studio.fillFromSample();
      const kept = studio.selected();

      const creation = await studio.publish();
      const sent = sentVisibleTo(creation.request.body);
      creation.flush(aRecipe({ id: 'r-publique', title: SAMPLE_TITLE }), {
        status: 201,
        statusText: 'Created',
      });
      await studio.settle();

      expect(proposed).toEqual(['Famille Martin']);
      expect(kept).toEqual(['Tout le monde']);
      expect(sent).toEqual({ kind: 'public' });
    });

    it.each([
      ['un identifiant mal formé', 'pas-un-uuid', groupsList([COUSINS, FAMILLE])],
      [
        'un groupe que la personne ne peut pas choisir',
        OTHER_GROUP_ID,
        groupsList([COUSINS, FAMILLE]),
      ],
      ['un paramètre vide', '', groupsList([COUSINS, FAMILLE])],
      [
        'des groupes qui n’ont pas pu être lus',
        FAMILLE_MARTIN.id,
        { request: isGroupsRead, reply: groupProblem(500, 'INTERNAL', 'Erreur interne') },
      ],
    ])(
      'revient sans bruit à « Tout le monde » pour %s',
      async (_case: string, groupe: string, groupsRead: ExpectedRequest) => {
        const log = recordRequests();
        const studio = await openStudioWithGroups(groupsRead, studioFor(groupe), [log.provider]);
        const selectedOnArrival = studio.selected();
        const alertsOnArrival = studio.alerts();
        const notificationsOnArrival = notifications(studio);
        await studio.fillFromSample();

        const creation = await studio.publish();
        const sent = sentVisibleTo(creation.request.body);
        creation.flush(aRecipe({ id: 'r-publique', title: SAMPLE_TITLE }), {
          status: 201,
          statusText: 'Created',
        });
        await studio.settle();

        expect(selectedOnArrival).toEqual(['Tout le monde']);
        expect(alertsOnArrival).toStrictEqual([]);
        expect(notificationsOnArrival).toBeNull();
        expect(sent).toEqual({ kind: 'public' });
        expect(groupRequestsIn(log.sent())).toEqual(['GET /api/groups']);
      },
    );

    it('envoie un visiteur se connecter, puis le ramène sur la fenêtre avec le groupe choisi', async () => {
      const app = await openAccountApp(studioFor(FAMILLE_MARTIN.id), null);
      const signInAddress = new URL(addressBar(), 'http://localhost');

      await app.signInAs(aSessionBody(), [groupsList([COUSINS, FAMILLE])]);
      const studio = withStudio(app);

      expect(signInAddress.pathname).toBe('/connexion');
      expect(signInAddress.searchParams.get('returnUrl')).toBe(studioFor(FAMILLE_MARTIN.id));
      expect(addressBar()).toBe(studioFor(FAMILLE_MARTIN.id));
      expect(studio.selected()).toEqual(['Famille Martin']);
    });
  });

  describe('retour à la page du groupe', () => {
    const FROM_GROUP = `${STUDIO_URL}?groupe=${FAMILLE_MARTIN.id}&depuis=groupe`;
    const GROUP_PAGE = `/groupes/${FAMILLE_MARTIN.id}`;
    const studioAt = (query: Record<string, string>) =>
      `${STUDIO_URL}?${new URLSearchParams(query).toString()}`;
    const addressBar = () => TestBed.inject(Location).path(true);
    // Sous TestBed, le routeur écrit dans la navigation de plate-forme simulée, jamais dans window.history.
    const visitedOrigins = () =>
      TestBed.inject(PlatformNavigation)
        .entries()
        .map((entry) => new URL(entry.url ?? 'about:blank').origin);

    type Studio = ReturnType<typeof withStudio>;
    const closeWith = (dialog: HTMLElement, name: string) =>
      userEvent.click(within(dialog).getByRole('button', { name }));
    const backOnGroupPage = async (studio: Studio): Promise<void> => {
      await vi.waitFor(() => {
        TestBed.tick();
        expect(addressBar()).toBe(GROUP_PAGE);
      });
      await studio.respond({
        request: isGroupRead(FAMILLE_MARTIN.id),
        reply: serveJson(aGroupDetail({ id: FAMILLE_MARTIN.id, name: FAMILLE_MARTIN.name })),
      });
    };
    const backHome = async (studio: Studio): Promise<void> => {
      await vi.waitFor(() => {
        TestBed.tick();
        expect(studio.router.url).toBe('/');
      });
      await studio.settle();
    };

    it.each([
      ['le bouton « Fermer »', (dialog: HTMLElement) => closeWith(dialog, 'Fermer')],
      ['le bouton « Annuler »', (dialog: HTMLElement) => closeWith(dialog, 'Annuler')],
      [
        'la touche Échap',
        async () => {
          await userEvent.keyboard('{Escape}');
        },
      ],
      [
        'un clic sur le fond',
        async (dialog: HTMLElement) => {
          const backdrop = dialog.parentElement;
          if (backdrop === null) throw new Error('fenêtre d’ajout sans fond');
          await userEvent.click(backdrop);
        },
      ],
    ])(
      'ramène sur la page du groupe quand on ferme la fenêtre par %s',
      async (_case: string, close: (dialog: HTMLElement) => Promise<void>) => {
        const studio = await openStudioWithGroups(groupsList([COUSINS, FAMILLE]), FROM_GROUP);

        await close(studio.studio());
        await backOnGroupPage(studio);

        expect(studio.view.queryByRole('dialog', { name: STUDIO })).toBeNull();
        expect(studio.main().getByRole('region', { name: 'Recettes du groupe' })).toBeTruthy();
      },
    );

    it.each([
      {
        choice: 'Famille Martin',
        created: () => aGroupRecipe(FAMILLE_MARTIN, { id: 'r-groupe', title: SAMPLE_TITLE }),
      },
      {
        choice: 'Tout le monde',
        created: () => aRecipe({ id: 'r-publique', title: SAMPLE_TITLE }),
      },
    ])(
      'ramène sur la page du groupe après une publication réussie pour « $choice »',
      async ({ choice, created }) => {
        const studio = await openStudioWithGroups(groupsList([COUSINS, FAMILLE]), FROM_GROUP);
        await studio.fillFromSample();
        await studio.choose(choice);

        const creation = await studio.publish();
        creation.flush(created(), { status: 201, statusText: 'Created' });
        await backOnGroupPage(studio);

        expect(studio.view.queryByRole('dialog', { name: STUDIO })).toBeNull();
      },
    );

    it.each([
      { failure: '422 groupe indisponible', status: 422, code: 'GROUP_UNAVAILABLE' },
      { failure: '500 erreur interne', status: 500, code: 'INTERNAL' },
    ])(
      'garde la fenêtre ouverte, sans navigation, quand la publication échoue ($failure)',
      async ({ status, code }) => {
        const studio = await openStudioWithGroups(groupsList([COUSINS, FAMILLE]), FROM_GROUP);
        await studio.fillFromSample();

        const creation = await studio.publish();
        groupProblem(status, code, 'Refus')(creation);
        await studio.settle();

        expect(studio.studio()).toBeTruthy();
        expect(studio.dialog.getByLabelText('Titre de la recette *')).toHaveProperty(
          'value',
          SAMPLE_TITLE,
        );
        expect(addressBar()).toBe(FROM_GROUP);
      },
    );

    it('ramène sur la page du groupe même quand ses groupes n’ont pas pu être lus', async () => {
      const studio = await openStudioWithGroups(
        { request: isGroupsRead, reply: groupProblem(500, 'INTERNAL', 'Erreur interne') },
        FROM_GROUP,
      );

      await closeWith(studio.studio(), 'Fermer');
      await backOnGroupPage(studio);

      expect(studio.view.queryByRole('dialog', { name: STUDIO })).toBeNull();
    });

    it.each([
      ['un identifiant de groupe mal formé', { groupe: 'pas-un-uuid', depuis: 'groupe' }],
      [
        'une adresse sans schéma à la place du groupe',
        { groupe: '//evil.example', depuis: 'groupe' },
      ],
      [
        'une adresse absolue à la place du groupe',
        { groupe: 'https://evil.example/groupes', depuis: 'groupe' },
      ],
      [
        'un chemin qui remonte depuis le groupe',
        { groupe: `${FAMILLE_MARTIN.id}/../../admin`, depuis: 'groupe' },
      ],
      ['une origine inconnue', { groupe: FAMILLE_MARTIN.id, depuis: '//evil.example' }],
      ['une origine sans groupe', { depuis: 'groupe' }],
      ['un groupe sans origine', { groupe: FAMILLE_MARTIN.id }],
    ])(
      'revient à l’accueil, sans quitter le site, pour %s',
      async (_case: string, query: Record<string, string>) => {
        const studio = await openStudioWithGroups(groupsList([COUSINS, FAMILLE]), studioAt(query));

        await closeWith(studio.studio(), 'Fermer');
        await backHome(studio);

        expect(studio.view.queryByRole('dialog', { name: STUDIO })).toBeNull();
        expect(new Set(visitedOrigins()).size).toBe(1);
      },
    );

    it('revient à l’accueil après publication quand une adresse remplace le groupe', async () => {
      const studio = await openStudioWithGroups(
        groupsList([COUSINS, FAMILLE]),
        studioAt({ groupe: '//evil.example', depuis: 'groupe' }),
      );
      await studio.fillFromSample();

      const creation = await studio.publish();
      creation.flush(aRecipe({ id: 'r-publique', title: SAMPLE_TITLE }), {
        status: 201,
        statusText: 'Created',
      });
      await backHome(studio);

      expect(studio.view.queryByRole('dialog', { name: STUDIO })).toBeNull();
      expect(new Set(visitedOrigins()).size).toBe(1);
    });

    it('ramène sur la page du groupe un visiteur passé par la connexion', async () => {
      const app = await openAccountApp(FROM_GROUP, null);
      const signInAddress = new URL(addressBar(), 'http://localhost');
      await app.signInAs(aSessionBody(), [groupsList([COUSINS, FAMILLE])]);
      const studio = withStudio(app);
      const afterSignIn = addressBar();

      await closeWith(studio.studio(), 'Fermer');
      await backOnGroupPage(studio);

      expect(signInAddress.searchParams.get('returnUrl')).toBe(FROM_GROUP);
      expect(afterSignIn).toBe(FROM_GROUP);
      expect(studio.view.queryByRole('dialog', { name: STUDIO })).toBeNull();
    });
  });
});

describe('Fenêtre d’ajout — lignes d’ingrédients et d’étapes', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  const openStudio = async () => {
    const app = await openAccountApp('/recettes/nouvelle', aSessionBody(), [availability(false)]);
    const dialog = within(app.view.getByRole('dialog', { name: STUDIO }));
    const values = (placeholder: string) =>
      dialog.getAllByPlaceholderText<HTMLInputElement>(placeholder).map((field) => field.value);
    const fill = async (placeholder: string, texts: readonly string[]) => {
      const fields = dialog.getAllByPlaceholderText(placeholder);
      for (const [index, text] of texts.entries()) {
        const field = fields[index];
        if (!field) throw new Error(`Champ « ${placeholder} » n°${String(index + 1)} absent`);
        await userEvent.clear(field);
        await userEvent.type(field, text);
      }
      await app.settle();
    };
    const second = (elements: readonly HTMLElement[]): HTMLElement => {
      const element = elements[1];
      if (!element) throw new Error('Deuxième élément absent');
      return element;
    };
    return { app, dialog, values, fill, second };
  };

  it('garde Tab et Maj+Tab dans le Studio, en bouclant d’un bout à l’autre', async () => {
    const { app } = await openStudio();
    const studio = app.view.getByRole('dialog', { name: STUDIO });
    const first = within(studio).getByRole('button', { name: 'Fermer' });
    const last = within(studio)
      .getAllByRole<HTMLButtonElement>('button')
      .filter((button) => !button.disabled)
      .at(-1);
    if (!last || last === first) throw new Error('Un dernier bouton distinct attendu');

    last.focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(first);

    await userEvent.tab({ shift: true });
    expect(document.activeElement).toBe(last);
  });

  describe('sortie avec une saisie en cours', () => {
    const TITLE = 'Titre de la recette *';
    const pressEscape = async (): Promise<void> => {
      await userEvent.keyboard('{Escape}');
    };
    const leavings: readonly (readonly [string, (studio: HTMLElement) => Promise<void>])[] = [
      [
        'le bouton « Annuler »',
        (studio) => userEvent.click(within(studio).getByRole('button', { name: 'Annuler' })),
      ],
      [
        'un clic à côté de la fenêtre',
        async (studio) => {
          if (!studio.parentElement) throw new Error('Fond de la fenêtre absent');
          await userEvent.click(studio.parentElement);
        },
      ],
      ['la touche Échap', pressEscape],
      [
        'une navigation vers une autre page',
        () => {
          void TestBed.inject(Router).navigateByUrl('/compte');
          return Promise.resolve();
        },
      ],
    ];
    const typeThenLeave = async (leave: (studio: HTMLElement) => Promise<void>) => {
      const { app, dialog } = await openStudio();
      await userEvent.type(dialog.getByLabelText(TITLE), 'Gratin de Mamie');
      await leave(app.view.getByRole('dialog', { name: STUDIO }));
      // La navigation attend la réponse : l'application n'est pas stable, on guette la question.
      const confirmation = await vi.waitFor(() => {
        TestBed.tick();
        return app.view.getByRole('alertdialog', { name: 'Quitter sans publier ?' });
      });
      return { app, dialog, confirmation: within(confirmation) };
    };

    it.each(leavings)('demande confirmation avant de la perdre par %s', async (_way, leave) => {
      const { app, dialog, confirmation } = await typeThenLeave(leave);

      await userEvent.click(confirmation.getByRole('button', { name: 'Annuler' }));
      await app.settle();

      expect(app.router.url).toBe('/recettes/nouvelle');
      expect(dialog.getByLabelText<HTMLInputElement>(TITLE).value).toBe('Gratin de Mamie');
    });

    describe('à la fermeture ou au rechargement de l’onglet', () => {
      // Annulé, l'événement fait poser sa propre question au navigateur.
      const browserAsks = (): boolean =>
        !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));

      it('ne retient pas un formulaire vierge', async () => {
        await openStudio();

        expect(browserAsks()).toBe(false);
      });

      it('fait demander confirmation par le navigateur quand une saisie serait perdue', async () => {
        const { dialog } = await openStudio();
        await userEvent.type(dialog.getByLabelText(TITLE), 'Gratin de Mamie');

        expect(browserAsks()).toBe(true);
      });

      it('ne retient plus rien une fois le Studio quitté', async () => {
        const { app, confirmation } = await typeThenLeave(pressEscape);
        await userEvent.click(confirmation.getByRole('button', { name: 'Quitter' }));
        await vi.waitFor(() => {
          TestBed.tick();
          expect(app.router.url).toBe('/');
        });

        expect(browserAsks()).toBe(false);
      });
    });

    it('garde l’historique intact quand on refuse de partir après un retour du navigateur', async () => {
      const app = await openAccountApp('/', aSessionBody());
      // Fait au démarrage réel de l'application, pas par le harnais : écoute du bouton retour.
      app.router.setUpLocationChangeListener();
      await app.router.navigateByUrl('/recettes/nouvelle');
      await app.settle();
      const dialog = within(app.view.getByRole('dialog', { name: STUDIO }));
      await userEvent.type(dialog.getByLabelText(TITLE), 'Gratin de Mamie');
      const history = TestBed.inject(PlatformNavigation);
      const visited = () => history.entries().map(({ url }) => new URL(url ?? '').pathname);
      const before = visited();

      TestBed.inject(Location).back();
      const confirmation = await vi.waitFor(() => {
        TestBed.tick();
        return app.view.getByRole('alertdialog', { name: 'Quitter sans publier ?' });
      });
      await userEvent.click(within(confirmation).getByRole('button', { name: 'Annuler' }));
      await app.settle();

      await vi.waitFor(() => {
        expect(history.currentEntry?.index).toBe(before.length - 1);
      });
      expect(visited()).toEqual(before);
      expect(dialog.getByLabelText<HTMLInputElement>(TITLE).value).toBe('Gratin de Mamie');
    });

    it('ferme la fenêtre une fois la perte confirmée', async () => {
      const { app, confirmation } = await typeThenLeave(pressEscape);

      await userEvent.click(confirmation.getByRole('button', { name: 'Quitter' }));
      await vi.waitFor(() => {
        TestBed.tick();
        expect(app.router.url).toBe('/');
      });
    });
  });

  it('garde la saisie des autres lignes quand on supprime un ingrédient du milieu', async () => {
    const { app, dialog, values, fill, second } = await openStudio();
    await userEvent.click(dialog.getByRole('button', { name: '+ Ajouter ingrédient' }));
    await app.settle();
    await fill('Nom (ex: Poireaux)', ['Poireaux', 'Lardons', 'Crème']);
    await fill('Quantité (ex: 3 pièces)', ['3', '200 g', '20 cl']);
    const kept = dialog.getAllByPlaceholderText('Nom (ex: Poireaux)')[2];

    await userEvent.click(second(dialog.getAllByTitle('Supprimer')));
    await app.settle();

    expect(values('Nom (ex: Poireaux)')).toEqual(['Poireaux', 'Crème']);
    expect(values('Quantité (ex: 3 pièces)')).toEqual(['3', '20 cl']);
    expect(dialog.getAllByPlaceholderText('Nom (ex: Poireaux)')[1]).toBe(kept);
  });

  it('garde la saisie des autres étapes quand on supprime une étape du milieu', async () => {
    const { app, dialog, values, fill, second } = await openStudio();
    await userEvent.click(dialog.getByRole('button', { name: '+ Ajouter une étape' }));
    await userEvent.click(dialog.getByRole('button', { name: '+ Ajouter une étape' }));
    await app.settle();
    await fill('Instructions précises...', ['Émincer', 'Revenir', 'Enfourner']);
    const kept = dialog.getAllByPlaceholderText('Instructions précises...')[2];

    await userEvent.click(second(dialog.getAllByRole('button', { name: 'Supprimer' })));
    await app.settle();

    expect(values('Instructions précises...')).toEqual(['Émincer', 'Enfourner']);
    expect(dialog.getAllByPlaceholderText('Instructions précises...')[1]).toBe(kept);
  });

  describe('validation', () => {
    const PUBLISH = 'Publier sur RecetteFlix';
    const TITLE = 'Titre de la recette *';
    const SYNOPSIS = 'Synopsis accrocheur (description) *';
    const TITLE_TOO_SHORT = 'Le titre doit comporter au moins 2 caractères';

    const describedBy = (field: HTMLElement): string =>
      (field.getAttribute('aria-describedby') ?? '')
        .split(' ')
        .map((id) => document.getElementById(id)?.textContent.trim() ?? '')
        .join(' ');

    it('signale chaque champ fautif sous son champ, n’envoie rien et place le focus sur le premier', async () => {
      const { app, dialog } = await openStudio();

      await userEvent.click(dialog.getByRole('button', { name: PUBLISH }));
      await app.settle();

      const title = dialog.getByLabelText(TITLE);
      const synopsis = dialog.getByLabelText(SYNOPSIS);
      expect(title.getAttribute('aria-invalid')).toBe('true');
      expect(describedBy(title)).toBe(TITLE_TOO_SHORT);
      expect(describedBy(synopsis)).toBe('Le synopsis doit comporter au moins 5 caractères');
      expect(dialog.getByText('Au moins un ingrédient requis')).toBeTruthy();
      expect(dialog.getByText('Au moins une étape requise')).toBeTruthy();
      expect(dialog.getByRole('alert').textContent).toContain(
        'Corrigez les champs signalés avant de publier.',
      );
      expect(document.activeElement).toBe(title);
      app.httpMock.expectNone(CREATE);
    });

    it('ne signale aucun champ avant la première tentative de publication', async () => {
      const { dialog } = await openStudio();

      expect(dialog.getByLabelText(TITLE).getAttribute('aria-invalid')).toBe('false');
      expect(dialog.queryByText(TITLE_TOO_SHORT)).toBeNull();
      expect(dialog.queryByRole('alert')).toBeNull();
    });

    it('retire l’erreur d’un champ dès qu’il est corrigé', async () => {
      const { app, dialog } = await openStudio();
      await userEvent.click(dialog.getByRole('button', { name: PUBLISH }));
      await app.settle();

      await userEvent.type(dialog.getByLabelText(TITLE), 'Tarte aux poireaux');
      await app.settle();

      expect(dialog.getByLabelText(TITLE).getAttribute('aria-invalid')).toBe('false');
      expect(dialog.queryByText(TITLE_TOO_SHORT)).toBeNull();
    });

    it('signale une durée vidée sur son champ', async () => {
      const { app, dialog } = await openStudio();
      const prep = dialog.getByLabelText('Préparation (min)');
      await userEvent.clear(prep);

      await userEvent.click(dialog.getByRole('button', { name: PUBLISH }));
      await app.settle();

      expect(describedBy(prep)).toBe('Indiquez un nombre.');
    });

    it('publie la recette saisie une fois les champs corrigés', async () => {
      const { app, dialog, fill } = await openStudio();
      await userEvent.click(dialog.getByRole('button', { name: PUBLISH }));
      await app.settle();
      await userEvent.type(dialog.getByLabelText(TITLE), 'Tarte aux poireaux');
      await userEvent.type(dialog.getByLabelText(SYNOPSIS), 'Un classique du dimanche.');
      await fill('Nom (ex: Poireaux)', ['Poireaux']);
      await fill('Quantité (ex: 3 pièces)', ['3']);
      await fill('Instructions précises...', ['Émincer les poireaux.']);

      await userEvent.click(dialog.getByRole('button', { name: PUBLISH }));
      await app.settle();

      const sent: unknown = app.httpMock.expectOne(CREATE).request.body;
      expect(sent).toMatchObject({
        title: 'Tarte aux poireaux',
        synopsis: 'Un classique du dimanche.',
        prepTimeMinutes: 15,
        ingredients: [{ name: 'Poireaux', amount: '3' }],
        steps: [{ order: 1, title: 'Préparation', instruction: 'Émincer les poireaux.' }],
        visibleTo: { kind: 'public' },
      });
    });
  });
});
