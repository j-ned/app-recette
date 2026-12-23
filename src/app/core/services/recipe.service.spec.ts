import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { RecipeService } from './recipe.service';
import { INITIAL_RECIPES } from '../data/initial-recipes';
import { NotificationStore } from '../notifications/notification-store';
import { shownNotices } from '../notifications/testing/shown-notices';
import { RecipeGateway } from '../../features/recipes/domain/gateways/recipe.gateway';
import { HttpRecipeGateway } from '../../features/recipes/infra/http-recipe.gateway';
import { AuthGateway } from '../../features/auth/domain/auth.gateway';
import { HttpAuthGateway } from '../../features/auth/infra/http-auth.gateway';
import { SessionStore } from '../../features/auth/session.store';
import { FavoritesGateway } from '../../features/favorites/domain/favorites.gateway';
import { HttpFavoritesGateway } from '../../features/favorites/infra/http-favorites.gateway';
import { aSessionBody } from '../../features/auth/testing/session-body.builder';
import {
  GET_SESSION,
  type Reply,
  answerSession,
  networkFailure,
  refuse,
} from '../../features/auth/testing/auth-page.harness';
import {
  aCreateRecipeInput,
  aNewRecipeRequest,
  aRecipe,
} from '../../features/recipes/testing/recipe.builder';
import { browserStorageSnapshot } from '../../features/recipes/testing/browser-storage';
import { FavoritesStore } from '../../features/favorites/favorites.store';
import {
  ACCOUNT_FAVORITES,
  LOCAL_FAVORITES_KEY,
  answerAccountFavorites,
} from '../../features/favorites/testing/favorites-http';
import {
  CREATE,
  IMPORT,
  LIST,
  WRITE_FAILURES,
  type WriteFailure,
  deletion,
} from '../../features/recipes/testing/write-failures';

const DEMO_CATALOGUE = INITIAL_RECIPES.map((recipe) => aRecipe({ ...recipe, canEdit: false }));
const OWN_RECIPE = aRecipe({ id: 'recette-ana', title: 'Gratin de la maison', canEdit: true });
const MARMITON_POIREAUX =
  'https://www.marmiton.org/recettes/recette_tarte-aux-poireaux-et-aux-lardons_12850.aspx';
const DELETED = { kind: 'success', text: 'Recette supprimée.' } as const;
const added = (title: string) =>
  ({ kind: 'success', text: `Recette « ${title} » ajoutée au catalogue.` }) as const;
const ingredientsOf = (count: number) =>
  Array.from({ length: count }, (_, index) => ({ name: `Ingrédient ${index + 1}`, amount: '1' }));
const stepsOf = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    order: index + 1,
    instruction: `Instruction ${index + 1}.`,
  }));

const startService = async (catalogue: readonly object[] = DEMO_CATALOGUE) => {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: RecipeGateway, useClass: HttpRecipeGateway },
      { provide: AuthGateway, useClass: HttpAuthGateway },
      { provide: FavoritesGateway, useClass: HttpFavoritesGateway },
    ],
  });
  const httpMock = TestBed.inject(HttpTestingController);
  const service = TestBed.inject(RecipeService);
  const notifications = TestBed.inject(NotificationStore);
  const settle = () => TestBed.inject(ApplicationRef).whenStable();
  await answerSession(httpMock, null);
  TestBed.tick();
  httpMock.expectOne(LIST).flush(catalogue);
  await settle();
  return { httpMock, service, notifications, settle };
};

const startWithoutCatalogue = async (answerList?: Reply) => {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: RecipeGateway, useClass: HttpRecipeGateway },
      { provide: AuthGateway, useClass: HttpAuthGateway },
      { provide: FavoritesGateway, useClass: HttpFavoritesGateway },
    ],
  });
  const httpMock = TestBed.inject(HttpTestingController);
  const service = TestBed.inject(RecipeService);
  const notifications = TestBed.inject(NotificationStore);
  await answerSession(httpMock, null);
  TestBed.tick();
  if (answerList !== undefined) {
    answerList(httpMock.expectOne(LIST));
    await TestBed.inject(ApplicationRef).whenStable();
  }
  return { httpMock, service, notifications };
};

describe('RecipeService', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('devrait être initialisé avec les recettes de démonstration', async () => {
    const { service } = await startService();

    expect(service.recipes().length).toBeGreaterThan(0);
  });

  describe('création', () => {
    it('n’ajoute la recette qu’après la réponse 201, avec l’identifiant du serveur, et l’annonce', async () => {
      const { httpMock, service, notifications, settle } = await startService();
      const before = service.recipes();
      const input = aNewRecipeRequest({ title: 'Crêpes bretonnes au beurre salé' });
      const saved = aRecipe({ id: 'r-serveur-42', title: 'Crêpes bretonnes au beurre salé' });

      const created = service.createRecipe(input);
      await Promise.resolve();
      const req = httpMock.expectOne(CREATE);
      const pendingList = service.recipes();
      req.flush(saved, { status: 201, statusText: 'Created' });
      await settle();

      expect(pendingList).toEqual(before);
      expect(req.request.body).toEqual(input);
      expect(service.recipes()).toEqual([saved, ...before]);
      await expect(created).resolves.toEqual(saved);
      expect(shownNotices(notifications)).toEqual([added('Crêpes bretonnes au beurre salé')]);
    });

    it.each(WRITE_FAILURES)(
      'laisse le catalogue et le stockage intacts et annonce le refus ($label)',
      async ({ reply, kind, message }: WriteFailure) => {
        const { httpMock, service, notifications, settle } = await startService();
        const before = service.recipes();
        const storageBefore = browserStorageSnapshot();

        const created = service.createRecipe(aNewRecipeRequest());
        await Promise.resolve();
        reply(httpMock.expectOne(CREATE));
        await settle();

        expect(service.recipes()).toEqual(before);
        expect(browserStorageSnapshot()).toBe(storageBefore);
        expect(shownNotices(notifications)).toEqual([{ kind, text: message }]);
        await expect(created).resolves.toBeNull();
      },
    );
  });

  describe('suppression', () => {
    it('ne retire la recette qu’après la réponse 200, ferme son détail et l’annonce', async () => {
      const { httpMock, service, notifications, settle } = await startService([
        OWN_RECIPE,
        ...DEMO_CATALOGUE,
      ]);
      service.openRecipeDetail(OWN_RECIPE);

      const deleted = service.deleteRecipe(OWN_RECIPE.id);
      await Promise.resolve();
      const req = httpMock.expectOne(deletion(OWN_RECIPE.id));
      const pendingIds = service.recipes().map((recipe) => recipe.id);
      req.flush({ id: OWN_RECIPE.id });
      await settle();

      expect(pendingIds).toContain(OWN_RECIPE.id);
      expect(service.recipes()).toEqual(DEMO_CATALOGUE);
      expect(service.selectedRecipe()).toBeNull();
      await expect(deleted).resolves.toBe(true);
      expect(shownNotices(notifications)).toEqual([DELETED]);
    });

    it.each(WRITE_FAILURES)(
      'garde la recette, son détail et le stockage et annonce le refus ($label)',
      async ({ reply, kind, message }: WriteFailure) => {
        const { httpMock, service, notifications, settle } = await startService([
          OWN_RECIPE,
          ...DEMO_CATALOGUE,
        ]);
        service.openRecipeDetail(OWN_RECIPE);
        const storageBefore = browserStorageSnapshot();

        const deleted = service.deleteRecipe(OWN_RECIPE.id);
        await Promise.resolve();
        reply(httpMock.expectOne(deletion(OWN_RECIPE.id)));
        await settle();

        expect(service.recipes()).toEqual([OWN_RECIPE, ...DEMO_CATALOGUE]);
        expect(service.selectedRecipe()).toEqual(OWN_RECIPE);
        expect(browserStorageSnapshot()).toBe(storageBefore);
        expect(shownNotices(notifications)).toEqual([{ kind, text: message }]);
        await expect(deleted).resolves.toBe(false);
      },
    );
  });

  describe('import depuis un lien', () => {
    it('renvoie la saisie extraite par le serveur et annonce ce qu’elle contient', async () => {
      const { httpMock, service, notifications } = await startService();
      const extracted = aCreateRecipeInput({ title: 'Tarte aux poireaux maison' });

      const imported = service.importRecipeFromUrl(MARMITON_POIREAUX);
      await Promise.resolve();
      httpMock.expectOne(IMPORT).flush(extracted);

      await expect(imported).resolves.toEqual(extracted);
      expect(shownNotices(notifications)).toEqual([
        {
          kind: 'success',
          text: 'Recette « Tarte aux poireaux maison » importée : 1 ingrédient, 1 étape. Vérifiez-la puis enregistrez-la.',
        },
      ]);
    });

    it.each([
      [2, 1, '2 ingrédients, 1 étape'],
      [1, 3, '1 ingrédient, 3 étapes'],
      [4, 2, '4 ingrédients, 2 étapes'],
    ])(
      'accorde les comptes de l’import annoncé (%i ingrédient(s), %i étape(s))',
      async (ingredients: number, steps: number, counts: string) => {
        const { httpMock, service, notifications } = await startService();

        const imported = service.importRecipeFromUrl(MARMITON_POIREAUX);
        await Promise.resolve();
        httpMock.expectOne(IMPORT).flush(
          aCreateRecipeInput({
            title: 'Velouté de potimarron',
            ingredients: ingredientsOf(ingredients),
            steps: stepsOf(steps),
          }),
        );
        await imported;

        expect(shownNotices(notifications)).toEqual([
          {
            kind: 'success',
            text: `Recette « Velouté de potimarron » importée : ${counts}. Vérifiez-la puis enregistrez-la.`,
          },
        ]);
      },
    );

    it.each([
      [0, 3, 'sans ingrédients'],
      [2, 0, 'sans étapes'],
      [0, 0, 'sans ingrédients ni étapes'],
    ])(
      'prévient quand le site ne fournit pas tout (%i ingrédient(s), %i étape(s))',
      async (ingredients: number, steps: number, missing: string) => {
        const { httpMock, service, notifications } = await startService();

        const imported = service.importRecipeFromUrl(MARMITON_POIREAUX);
        await Promise.resolve();
        httpMock.expectOne(IMPORT).flush(
          aCreateRecipeInput({
            title: 'Bûche',
            ingredients: ingredientsOf(ingredients),
            steps: stepsOf(steps),
          }),
        );
        await imported;

        expect(shownNotices(notifications)).toEqual([
          {
            kind: 'warning',
            text: `Recette « Bûche » importée ${missing} : le site ne les fournit pas. Complétez-la avant de l’enregistrer.`,
          },
        ]);
      },
    );

    it.each(WRITE_FAILURES)(
      'n’invente aucune recette et annonce le refus ($label)',
      async ({ reply, kind, message }: WriteFailure) => {
        const { httpMock, service, notifications, settle } = await startService();

        const imported = service.importRecipeFromUrl(MARMITON_POIREAUX);
        await Promise.resolve();
        reply(httpMock.expectOne(IMPORT));
        await settle();

        await expect(imported).resolves.toBeNull();
        expect(shownNotices(notifications)).toEqual([{ kind, text: message }]);
      },
    );

    it('annonce le motif d’une extraction refusée par le serveur', async () => {
      const { httpMock, service, notifications, settle } = await startService();

      const imported = service.importRecipeFromUrl('https://exemple.test/recette');
      await Promise.resolve();
      httpMock.expectOne(IMPORT).flush(
        {
          type: 'about:blank',
          title: 'Import impossible',
          status: 422,
          detail: 'Aucune recette trouvée sur cette page.',
        },
        { status: 422, statusText: 'Unprocessable' },
      );
      await settle();

      await expect(imported).resolves.toBeNull();
      expect(shownNotices(notifications)).toEqual([
        {
          kind: 'warning',
          text: 'Aucune recette trouvée sur cette page.',
        },
      ]);
    });
  });

  describe('motif annoncé d’un refus', () => {
    it.each([
      { retryAfter: '1', message: 'Trop de requêtes. Réessayez dans 1 seconde.' },
      { retryAfter: '2', message: 'Trop de requêtes. Réessayez dans 2 secondes.' },
    ])(
      'accorde le délai d’attente au nombre de secondes (Retry-After: $retryAfter)',
      async ({ retryAfter, message }) => {
        const { httpMock, service, notifications, settle } = await startService();

        const created = service.createRecipe(aNewRecipeRequest());
        await Promise.resolve();
        refuse(
          429,
          { type: 'about:blank', title: 'Trop de requêtes', status: 429 },
          { 'Retry-After': retryAfter },
        )(httpMock.expectOne(CREATE));
        await settle();

        expect(shownNotices(notifications)).toEqual([{ kind: 'warning', text: message }]);
        await expect(created).resolves.toBeNull();
      },
    );

    it.each([
      { status: 400, body: { type: 'about:blank', title: 'Requête invalide', status: 400 } },
      { status: 422, body: null },
    ])(
      'annonce un refus générique quand un $status ne donne aucun détail',
      async ({ status, body }) => {
        const { httpMock, service, notifications, settle } = await startService();

        const created = service.createRecipe(aNewRecipeRequest());
        await Promise.resolve();
        refuse(status, body)(httpMock.expectOne(CREATE));
        await settle();

        expect(shownNotices(notifications)).toEqual([
          {
            kind: 'error',
            text: 'La demande a été refusée par le serveur.',
          },
        ]);
        await expect(created).resolves.toBeNull();
      },
    );

    it('annonce une recette introuvable quand la suppression répond 404', async () => {
      const { httpMock, service, notifications, settle } = await startService([
        OWN_RECIPE,
        ...DEMO_CATALOGUE,
      ]);

      const deleted = service.deleteRecipe(OWN_RECIPE.id);
      await Promise.resolve();
      refuse(404, { type: 'about:blank', title: 'Introuvable', status: 404 })(
        httpMock.expectOne(deletion(OWN_RECIPE.id)),
      );
      await settle();

      expect(shownNotices(notifications)).toEqual([
        {
          kind: 'error',
          text: 'La recette demandée est introuvable.',
        },
      ]);
      await expect(deleted).resolves.toBe(false);
    });
  });

  describe('écriture réussie sans catalogue chargé', () => {
    it('crée la recette pendant le chargement sans toucher au catalogue à venir', async () => {
      const { httpMock, service, notifications } = await startWithoutCatalogue();
      const saved = aRecipe({ id: 'r-serveur-9', title: 'Tian provençal' });

      const created = service.createRecipe(aNewRecipeRequest({ title: 'Tian provençal' }));
      await Promise.resolve();
      httpMock.expectOne(CREATE).flush(saved, { status: 201, statusText: 'Created' });

      await expect(created).resolves.toEqual(saved);
      expect(shownNotices(notifications)).toEqual([added('Tian provençal')]);
      httpMock.expectOne(LIST).flush(DEMO_CATALOGUE);
      await TestBed.inject(ApplicationRef).whenStable();
      expect(service.recipes()).toEqual(DEMO_CATALOGUE);
    });

    it('crée la recette sans erreur quand le catalogue est indisponible', async () => {
      const { httpMock, service, notifications } = await startWithoutCatalogue(networkFailure);
      const saved = aRecipe({ id: 'r-serveur-9', title: 'Tian provençal' });

      const created = service.createRecipe(aNewRecipeRequest({ title: 'Tian provençal' }));
      await Promise.resolve();
      httpMock.expectOne(CREATE).flush(saved, { status: 201, statusText: 'Created' });

      await expect(created).resolves.toEqual(saved);
      expect(shownNotices(notifications)).toEqual([added('Tian provençal')]);
      expect(service.catalogueUnavailable()).toBe(true);
      expect(service.recipes()).toEqual([]);
    });

    it('supprime la recette pendant le chargement sans toucher au catalogue à venir', async () => {
      const { httpMock, service, notifications } = await startWithoutCatalogue();

      const deleted = service.deleteRecipe(OWN_RECIPE.id);
      await Promise.resolve();
      httpMock.expectOne(deletion(OWN_RECIPE.id)).flush({ id: OWN_RECIPE.id });

      await expect(deleted).resolves.toBe(true);
      expect(shownNotices(notifications)).toEqual([DELETED]);
      httpMock.expectOne(LIST).flush([OWN_RECIPE, ...DEMO_CATALOGUE]);
      await TestBed.inject(ApplicationRef).whenStable();
      expect(service.recipes()).toEqual([OWN_RECIPE, ...DEMO_CATALOGUE]);
    });

    it('supprime la recette sans erreur quand le catalogue est indisponible', async () => {
      const { httpMock, service, notifications } = await startWithoutCatalogue(networkFailure);

      const deleted = service.deleteRecipe(OWN_RECIPE.id);
      await Promise.resolve();
      httpMock.expectOne(deletion(OWN_RECIPE.id)).flush({ id: OWN_RECIPE.id });

      await expect(deleted).resolves.toBe(true);
      expect(shownNotices(notifications)).toEqual([DELETED]);
      expect(service.catalogueUnavailable()).toBe(true);
    });
  });
});

describe('RecipeService — ajout d’une recette créée ailleurs', () => {
  const COPY = aRecipe({ id: 'r-copie', title: 'Tarte publique' });

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('place la recette en tête du catalogue chargé, sans annonce ni requête', async () => {
    const { httpMock, service, notifications } = await startService();

    service.addRecipe(COPY);

    expect(service.recipes()).toEqual([COPY, ...DEMO_CATALOGUE]);
    expect(shownNotices(notifications)).toEqual([]);
    httpMock.verify();
  });

  it('ne touche pas au catalogue encore en chargement', async () => {
    const { httpMock, service } = await startWithoutCatalogue();

    service.addRecipe(COPY);
    httpMock.expectOne(LIST).flush(DEMO_CATALOGUE);
    await TestBed.inject(ApplicationRef).whenStable();

    expect(service.recipes()).toEqual(DEMO_CATALOGUE);
  });

  it('laisse indisponible un catalogue dont la lecture a échoué', async () => {
    const { service } = await startWithoutCatalogue(networkFailure);

    service.addRecipe(COPY);

    expect(service.catalogueUnavailable()).toBe(true);
    expect(service.recipes()).toEqual([]);
  });
});

describe('RecipeService — le catalogue suit le lecteur', () => {
  const SIGN_OUT = { method: 'POST', url: '/api/auth/sign-out' };
  const SERVED_TO_ANA = [OWN_RECIPE];
  const editableBy = (service: RecipeService) =>
    service.recipes().map((recipe) => [recipe.id, recipe.canEdit]);

  const startAs = async (sessionBody: object | null, catalogue: readonly object[]) => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RecipeGateway, useClass: HttpRecipeGateway },
        { provide: AuthGateway, useClass: HttpAuthGateway },
        { provide: FavoritesGateway, useClass: HttpFavoritesGateway },
      ],
    });
    const httpMock = TestBed.inject(HttpTestingController);
    const service = TestBed.inject(RecipeService);
    const session = TestBed.inject(SessionStore);
    const settle = () => TestBed.inject(ApplicationRef).whenStable();
    await answerSession(httpMock, sessionBody);
    TestBed.tick();
    httpMock.expectOne(LIST).flush(catalogue);
    await answerAccountFavorites(httpMock);
    await settle();
    return { httpMock, service, session, settle };
  };

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('attend de connaître le lecteur avant de charger le catalogue', async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RecipeGateway, useClass: HttpRecipeGateway },
        { provide: AuthGateway, useClass: HttpAuthGateway },
        { provide: FavoritesGateway, useClass: HttpFavoritesGateway },
      ],
    });
    const httpMock = TestBed.inject(HttpTestingController);
    const service = TestBed.inject(RecipeService);
    TestBed.tick();

    expect(httpMock.match(LIST)).toEqual([]);
    await answerSession(httpMock, aSessionBody());
    TestBed.tick();
    httpMock.expectOne(LIST).flush(SERVED_TO_ANA);
    await answerAccountFavorites(httpMock);
    await TestBed.inject(ApplicationRef).whenStable();

    expect(editableBy(service)).toEqual([['recette-ana', true]]);
  });

  it.each([
    ['anonyme', null],
    ['connecté', aSessionBody()],
  ])(
    'ne charge le catalogue qu’une fois au démarrage pour un lecteur %s',
    async (_case: string, sessionBody: object | null) => {
      const { httpMock, settle } = await startAs(sessionBody, DEMO_CATALOGUE);

      TestBed.tick();
      await settle();

      expect(httpMock.match(LIST)).toEqual([]);
    },
  );

  it('recharge le catalogue pour l’utilisateur qui vient de se connecter', async () => {
    const { httpMock, service, session, settle } = await startAs(null, DEMO_CATALOGUE);

    const refreshed = session.refresh();
    await answerSession(httpMock, aSessionBody());
    await refreshed;
    TestBed.tick();
    httpMock.expectOne(LIST).flush(SERVED_TO_ANA);
    await answerAccountFavorites(httpMock);
    await settle();

    expect(editableBy(service)).toEqual([['recette-ana', true]]);
  });

  it('recharge le catalogue en visiteur après la déconnexion', async () => {
    const { httpMock, service, session, settle } = await startAs(aSessionBody(), SERVED_TO_ANA);

    const signingOut = session.signOut();
    httpMock.expectOne(SIGN_OUT).flush({ success: true });
    await signingOut;
    TestBed.tick();
    httpMock.expectOne(LIST).flush(DEMO_CATALOGUE);
    await settle();

    expect(editableBy(service)).toEqual(DEMO_CATALOGUE.map((recipe) => [recipe.id, false]));
  });

  it('recharge le catalogue en visiteur quand la session se révèle expirée', async () => {
    const { httpMock, service, session, settle } = await startAs(aSessionBody(), SERVED_TO_ANA);

    session.markSignedOut();
    TestBed.tick();
    httpMock.expectOne(LIST).flush(DEMO_CATALOGUE);
    await settle();

    expect(editableBy(service)).toEqual(DEMO_CATALOGUE.map((recipe) => [recipe.id, false]));
  });

  it('ne recharge pas le catalogue quand la session relue est celle du même lecteur', async () => {
    const { httpMock, service, session, settle } = await startAs(aSessionBody(), SERVED_TO_ANA);

    const refreshed = session.refresh();
    httpMock.expectOne(GET_SESSION).flush(aSessionBody());
    await refreshed;
    TestBed.tick();
    await settle();

    httpMock.expectNone(LIST);
    expect(editableBy(service)).toEqual([['recette-ana', true]]);
  });
});

describe('RecipeService — « Ma Liste »', () => {
  const BANNER = 'https://images.unsplash.com/photo-1504674900247-0877df9cc836?w=1600';
  const velouteSansBanniere = aRecipe({ id: 'veloute', title: 'Velouté de potimarron' });
  const curryAvecBanniere = aRecipe({ id: 'curry', title: 'Curry de légumes', bannerUrl: BANNER });
  const tatinAvecBanniere = aRecipe({ id: 'tatin', title: 'Tarte Tatin', bannerUrl: BANNER });

  const startVisitor = async (catalogue: readonly object[], localFavorites: readonly string[]) => {
    localStorage.setItem(LOCAL_FAVORITES_KEY, JSON.stringify(localFavorites));
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RecipeGateway, useClass: HttpRecipeGateway },
        { provide: AuthGateway, useClass: HttpAuthGateway },
        { provide: FavoritesGateway, useClass: HttpFavoritesGateway },
      ],
    });
    const httpMock = TestBed.inject(HttpTestingController);
    const service = TestBed.inject(RecipeService);
    const favorites = TestBed.inject(FavoritesStore);
    await answerSession(httpMock, null);
    TestBed.tick();
    httpMock.expectOne(LIST).flush(catalogue);
    await TestBed.inject(ApplicationRef).whenStable();
    return { httpMock, service, favorites };
  };

  const idsOf = (recipes: readonly { readonly id: string }[]) => recipes.map((recipe) => recipe.id);

  afterEach(() => {
    localStorage.clear();
  });

  it('montre dans « Ma Liste » la recette que le visiteur vient d’ajouter', async () => {
    const { service, favorites } = await startVisitor(
      [velouteSansBanniere, curryAvecBanniere, tatinAvecBanniere],
      ['tatin'],
    );

    await favorites.toggle('curry');

    expect(idsOf(service.favoriteRecipes())).toEqual(['curry', 'tatin']);
  });

  it('retire de « Ma Liste » la recette que le visiteur enlève', async () => {
    const { service, favorites } = await startVisitor(
      [velouteSansBanniere, curryAvecBanniere, tatinAvecBanniere],
      ['tatin', 'curry'],
    );

    await favorites.toggle('tatin');

    expect(idsOf(service.favoriteRecipes())).toEqual(['curry']);
  });

  it('remplit « Ma Liste » avec les favoris du compte après la connexion', async () => {
    const { httpMock, service } = await startVisitor(
      [velouteSansBanniere, curryAvecBanniere, tatinAvecBanniere],
      [],
    );
    const session = TestBed.inject(SessionStore);

    const refreshed = session.refresh();
    await answerSession(httpMock, aSessionBody());
    await refreshed;
    TestBed.tick();
    httpMock.expectOne(LIST).flush([velouteSansBanniere, curryAvecBanniere, tatinAvecBanniere]);
    (await vi.waitFor(() => httpMock.expectOne(ACCOUNT_FAVORITES))).flush({
      recipeIds: ['veloute'],
    });

    await vi.waitFor(() => {
      expect(idsOf(service.favoriteRecipes())).toEqual(['veloute']);
    });
  });
});

describe('RecipeService — état du catalogue', () => {
  const SIGN_IN_AS_ANA = aSessionBody();

  const boot = () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RecipeGateway, useClass: HttpRecipeGateway },
        { provide: AuthGateway, useClass: HttpAuthGateway },
        { provide: FavoritesGateway, useClass: HttpFavoritesGateway },
      ],
    });
    const httpMock = TestBed.inject(HttpTestingController);
    const service = TestBed.inject(RecipeService);
    const session = TestBed.inject(SessionStore);
    const settle = () => TestBed.inject(ApplicationRef).whenStable();
    const statusOf = () => service.catalogueState().status;
    return { httpMock, service, session, settle, statusOf };
  };

  const bootWith = async (catalogue: readonly object[], sessionBody: object | null = null) => {
    const booted = boot();
    await answerSession(booted.httpMock, sessionBody);
    TestBed.tick();
    booted.httpMock.expectOne(LIST).flush(catalogue);
    await answerAccountFavorites(booted.httpMock);
    await booted.settle();
    return booted;
  };

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it.each([
    { served: [], final: 'empty' },
    { served: [OWN_RECIPE], final: 'ready' },
  ])(
    'reste « loading » jusqu’à la réponse puis passe à « $final »',
    async ({ served, final }: { served: readonly object[]; final: string }) => {
      const { httpMock, settle, statusOf } = boot();
      TestBed.tick();
      const beforeSession = statusOf();

      await answerSession(httpMock, null);
      TestBed.tick();
      const req = httpMock.expectOne(LIST);
      const whileFetching = statusOf();
      req.flush(served);
      await settle();

      expect([beforeSession, whileFetching, statusOf()]).toEqual(['loading', 'loading', final]);
    },
  );

  it('passe à « unavailable » quand le chargement échoue et le reste pendant « Réessayer »', async () => {
    const { httpMock, service, settle, statusOf } = boot();
    await answerSession(httpMock, null);
    TestBed.tick();
    networkFailure(httpMock.expectOne(LIST));
    await settle();
    const afterFailure = statusOf();

    service.reloadCatalogue();
    TestBed.tick();
    const req = httpMock.expectOne(LIST);
    const whileRetrying = [statusOf(), service.catalogueUnavailable(), service.catalogueRetrying()];
    req.flush([]);
    await settle();

    expect(afterFailure).toBe('unavailable');
    expect(whileRetrying).toEqual(['unavailable', true, true]);
    expect([statusOf(), service.catalogueUnavailable(), service.catalogueRetrying()]).toEqual([
      'empty',
      false,
      false,
    ]);
  });

  it('passe de « ready » à « empty » quand la dernière recette est supprimée', async () => {
    const { httpMock, service, settle, statusOf } = await bootWith([OWN_RECIPE], SIGN_IN_AS_ANA);
    const before = statusOf();

    const deleted = service.deleteRecipe(OWN_RECIPE.id);
    await Promise.resolve();
    httpMock.expectOne(deletion(OWN_RECIPE.id)).flush({ id: OWN_RECIPE.id });
    await settle();

    await expect(deleted).resolves.toBe(true);
    expect([before, statusOf()]).toEqual(['ready', 'empty']);
  });

  it('passe de « empty » à « ready » quand une première recette est créée', async () => {
    const { httpMock, service, settle, statusOf } = await bootWith([], SIGN_IN_AS_ANA);
    const before = statusOf();

    const created = service.createRecipe(aNewRecipeRequest({ title: OWN_RECIPE.title }));
    await Promise.resolve();
    httpMock.expectOne(CREATE).flush(OWN_RECIPE, { status: 201, statusText: 'Created' });
    await settle();

    await expect(created).resolves.toEqual(OWN_RECIPE);
    expect([before, statusOf()]).toEqual(['empty', 'ready']);
  });

  it('repasse par « loading » puis « empty » quand la session change', async () => {
    const { httpMock, session, settle, statusOf } = await bootWith(DEMO_CATALOGUE);
    const before = statusOf();

    const refreshed = session.refresh();
    await answerSession(httpMock, SIGN_IN_AS_ANA);
    await refreshed;
    TestBed.tick();
    const req = httpMock.expectOne(LIST);
    const whileReloading = statusOf();
    req.flush([]);
    await answerAccountFavorites(httpMock);
    await settle();

    expect([before, whileReloading, statusOf()]).toEqual(['ready', 'loading', 'empty']);
  });
});
