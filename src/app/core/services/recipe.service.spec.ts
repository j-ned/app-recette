import { ApplicationRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { RecipeService } from './recipe.service';
import { INITIAL_RECIPES } from '../data/initial-recipes';
import { NotificationStore } from '../notifications/notification-store';
import { RecipeGateway } from '../../features/recipes/domain/gateways/recipe.gateway';
import { HttpRecipeGateway } from '../../features/recipes/infra/http-recipe.gateway';
import { AuthGateway } from '../../features/auth/domain/auth.gateway';
import { HttpAuthGateway } from '../../features/auth/infra/http-auth.gateway';
import {
  GET_SESSION,
  type Reply,
  networkFailure,
  refuse,
} from '../../features/auth/testing/auth-page.harness';
import { aCreateRecipeInput, aRecipe } from '../../features/recipes/testing/recipe.builder';
import { browserStorageSnapshot } from '../../features/recipes/testing/browser-storage';
import {
  CREATE,
  IMPORT,
  LIST,
  WRITE_FAILURES,
  type WriteFailure,
  deletion,
} from '../../features/recipes/testing/write-failures';

const DEMO_CATALOGUE = INITIAL_RECIPES.map((recipe) => ({ ...recipe, canEdit: false }));
const OWN_RECIPE = aRecipe({ id: 'recette-ana', title: 'Gratin de la maison', canEdit: true });
const MARMITON_POIREAUX =
  'https://www.marmiton.org/recettes/recette_tarte-aux-poireaux-et-aux-lardons_12850.aspx';

const startService = async (catalogue: readonly object[] = DEMO_CATALOGUE) => {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: RecipeGateway, useClass: HttpRecipeGateway },
      { provide: AuthGateway, useClass: HttpAuthGateway },
    ],
  });
  const httpMock = TestBed.inject(HttpTestingController);
  const service = TestBed.inject(RecipeService);
  const notifications = TestBed.inject(NotificationStore);
  const settle = () => TestBed.inject(ApplicationRef).whenStable();
  TestBed.tick();
  for (const req of httpMock.match(GET_SESSION)) req.flush(null);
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
    ],
  });
  const httpMock = TestBed.inject(HttpTestingController);
  const service = TestBed.inject(RecipeService);
  const notifications = TestBed.inject(NotificationStore);
  TestBed.tick();
  for (const req of httpMock.match(GET_SESSION)) req.flush(null);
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

  it('devrait calculer le hero recipe', async () => {
    const { service } = await startService();

    expect(service.heroRecipe()).not.toBeNull();
  });

  it('devrait filtrer les recettes par recherche textuelle', async () => {
    const { service } = await startService();

    service.setSearchQuery('Burger');
    const filtered = service.filteredRecipes();
    expect(filtered.length).toBeGreaterThan(0);
    expect(
      filtered.every(
        (r) =>
          r.title.toLowerCase().includes('burger') || r.synopsis.toLowerCase().includes('burger'),
      ),
    ).toBe(true);
  });

  describe('création', () => {
    it('n’ajoute la recette qu’après la réponse 201, avec l’identifiant du serveur', async () => {
      const { httpMock, service, settle } = await startService();
      const before = service.recipes();
      const input = aCreateRecipeInput({ title: 'Crêpes bretonnes au beurre salé' });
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
    });

    it.each(WRITE_FAILURES)(
      'laisse le catalogue et le stockage intacts et annonce le refus ($label)',
      async ({ reply, message }: WriteFailure) => {
        const { httpMock, service, notifications, settle } = await startService();
        const before = service.recipes();
        const storageBefore = browserStorageSnapshot();

        const created = service.createRecipe(aCreateRecipeInput());
        await Promise.resolve();
        reply(httpMock.expectOne(CREATE));
        await settle();

        expect(service.recipes()).toEqual(before);
        expect(browserStorageSnapshot()).toBe(storageBefore);
        expect(notifications.current()).toEqual({ kind: 'error', text: message });
        await expect(created).resolves.toBeNull();
      },
    );
  });

  describe('suppression', () => {
    it('ne retire la recette qu’après la réponse 200 et ferme son détail', async () => {
      const { httpMock, service, settle } = await startService([OWN_RECIPE, ...DEMO_CATALOGUE]);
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
    });

    it.each(WRITE_FAILURES)(
      'garde la recette, son détail et le stockage et annonce le refus ($label)',
      async ({ reply, message }: WriteFailure) => {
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
        expect(notifications.current()).toEqual({ kind: 'error', text: message });
        await expect(deleted).resolves.toBe(false);
      },
    );
  });

  describe('import depuis un lien', () => {
    it('renvoie la saisie extraite par le serveur', async () => {
      const { httpMock, service } = await startService();
      const extracted = aCreateRecipeInput({ title: 'Tarte aux poireaux maison' });

      const imported = service.importRecipeFromUrl(MARMITON_POIREAUX);
      await Promise.resolve();
      httpMock.expectOne(IMPORT).flush(extracted);

      await expect(imported).resolves.toEqual(extracted);
    });

    it.each(WRITE_FAILURES)(
      'n’invente aucune recette et annonce le refus ($label)',
      async ({ reply, message }: WriteFailure) => {
        const { httpMock, service, notifications, settle } = await startService();

        const imported = service.importRecipeFromUrl(MARMITON_POIREAUX);
        await Promise.resolve();
        reply(httpMock.expectOne(IMPORT));
        await settle();

        await expect(imported).resolves.toBeNull();
        expect(notifications.current()).toEqual({ kind: 'error', text: message });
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
      expect(notifications.current()).toEqual({
        kind: 'error',
        text: 'Aucune recette trouvée sur cette page.',
      });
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

        const created = service.createRecipe(aCreateRecipeInput());
        await Promise.resolve();
        refuse(
          429,
          { type: 'about:blank', title: 'Trop de requêtes', status: 429 },
          { 'Retry-After': retryAfter },
        )(httpMock.expectOne(CREATE));
        await settle();

        expect(notifications.current()).toEqual({ kind: 'error', text: message });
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

        const created = service.createRecipe(aCreateRecipeInput());
        await Promise.resolve();
        refuse(status, body)(httpMock.expectOne(CREATE));
        await settle();

        expect(notifications.current()).toEqual({
          kind: 'error',
          text: 'La demande a été refusée par le serveur.',
        });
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

      expect(notifications.current()).toEqual({
        kind: 'error',
        text: 'La recette demandée est introuvable.',
      });
      await expect(deleted).resolves.toBe(false);
    });
  });

  describe('écriture réussie sans catalogue chargé', () => {
    it('crée la recette pendant le chargement sans toucher au catalogue à venir', async () => {
      const { httpMock, service, notifications } = await startWithoutCatalogue();
      const saved = aRecipe({ id: 'r-serveur-9', title: 'Tian provençal' });

      const created = service.createRecipe(aCreateRecipeInput({ title: 'Tian provençal' }));
      await Promise.resolve();
      httpMock.expectOne(CREATE).flush(saved, { status: 201, statusText: 'Created' });

      await expect(created).resolves.toEqual(saved);
      expect(notifications.current()).toBeNull();
      httpMock.expectOne(LIST).flush(DEMO_CATALOGUE);
      await TestBed.inject(ApplicationRef).whenStable();
      expect(service.recipes()).toEqual(DEMO_CATALOGUE);
    });

    it('crée la recette sans erreur quand le catalogue est indisponible', async () => {
      const { httpMock, service, notifications } = await startWithoutCatalogue(networkFailure);
      const saved = aRecipe({ id: 'r-serveur-9', title: 'Tian provençal' });

      const created = service.createRecipe(aCreateRecipeInput({ title: 'Tian provençal' }));
      await Promise.resolve();
      httpMock.expectOne(CREATE).flush(saved, { status: 201, statusText: 'Created' });

      await expect(created).resolves.toEqual(saved);
      expect(notifications.current()).toBeNull();
      expect(service.catalogueUnavailable()).toBe(true);
      expect(service.recipes()).toEqual([]);
    });

    it('supprime la recette pendant le chargement sans toucher au catalogue à venir', async () => {
      const { httpMock, service, notifications } = await startWithoutCatalogue();

      const deleted = service.deleteRecipe(OWN_RECIPE.id);
      await Promise.resolve();
      httpMock.expectOne(deletion(OWN_RECIPE.id)).flush({ id: OWN_RECIPE.id });

      await expect(deleted).resolves.toBe(true);
      expect(notifications.current()).toBeNull();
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
      expect(notifications.current()).toBeNull();
      expect(service.catalogueUnavailable()).toBe(true);
    });
  });
});
