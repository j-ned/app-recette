import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { within } from '@testing-library/angular';
import axe from 'axe-core';
import { App } from './app';
import { routes } from './app.routes';
import { INITIAL_RECIPES } from './core/data/initial-recipes';
import { RecipeGateway } from './features/recipes/domain/gateways/recipe.gateway';
import { HttpRecipeGateway } from './features/recipes/infra/http-recipe.gateway';
import { AuthGateway } from './features/auth/domain/auth.gateway';
import { HttpAuthGateway } from './features/auth/infra/http-auth.gateway';
import {
  GET_SESSION,
  answerSession,
  pathOf,
  refuse,
  tooManyAttempts,
} from './features/auth/testing/auth-page.harness';
import { aSessionBody, aSignInResponse } from './features/auth/testing/session-body.builder';
import userEvent from '@testing-library/user-event';
import { NotificationStore } from './core/notifications/notification-store';
import { RecipeService } from './core/services/recipe.service';
import { aCreateRecipeInput, aRecipe } from './features/recipes/testing/recipe.builder';
import { FavoritesGateway } from './features/favorites/domain/favorites.gateway';
import { HttpFavoritesGateway } from './features/favorites/infra/http-favorites.gateway';
import { answerAccountFavorites } from './features/favorites/testing/favorites-http';
import { anUnreadCount, isUnreadMessagesRead } from './features/messages/testing/messages-http';
import { UnreadMessagesGateway } from './features/messages/domain/unread-messages.gateway';
import { HttpUnreadMessagesGateway } from './features/messages/infra/http-unread-messages.gateway';
import { ImageEncoder } from './features/uploads/domain/image-encoder';
import { ImageUploadGateway } from './features/uploads/domain/image-upload.gateway';
import { FakeImageEncoder } from './features/uploads/testing/fake-image-encoder';
import { StubImageUploadGateway } from './features/uploads/testing/stub-image-upload.gateway';
import { CatalogFacade } from './features/recipes/catalog.facade';
import { browserStorageSnapshot } from './features/recipes/testing/browser-storage';
import {
  ALL_THREE_CRITERIA_URL,
  CRITERIA_CATALOGUE,
} from './features/recipes/testing/catalog-criteria';

describe('App', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: RecipeGateway, useClass: HttpRecipeGateway },
        { provide: AuthGateway, useClass: HttpAuthGateway },
        { provide: FavoritesGateway, useClass: HttpFavoritesGateway },
        { provide: UnreadMessagesGateway, useClass: HttpUnreadMessagesGateway },
      ],
    }).compileComponents();
  });

  it('devrait créer l’application RecetteFlix', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('devrait contenir le logo ou marque RECETTEFLIX', async () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const httpMock = TestBed.inject(HttpTestingController);
    await answerSession(httpMock, null);
    TestBed.tick();
    httpMock.expectOne({ method: 'GET', url: '/api/recipes' }).flush([]);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.textContent).toContain('RECETTE');
  });
});

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;
const catalogue = INITIAL_RECIPES.slice(0, 1).map((recipe) =>
  aRecipe({ ...recipe, canEdit: false }),
);
const heroTitle = catalogue.at(0)?.title ?? '';
// La fenêtre d'ajout lit les groupes de la personne : ici, elle n'en a aucun.
const GROUPS = { method: 'GET', url: '/api/groups' };

const bootAppAt = async (url: string, sessionBody: object | null) => {
  TestBed.configureTestingModule({
    providers: [
      provideRouter(routes),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: RecipeGateway, useClass: HttpRecipeGateway },
      { provide: AuthGateway, useClass: HttpAuthGateway },
      { provide: FavoritesGateway, useClass: HttpFavoritesGateway },
      { provide: UnreadMessagesGateway, useClass: HttpUnreadMessagesGateway },
      { provide: ImageUploadGateway, useValue: new StubImageUploadGateway() },
      { provide: ImageEncoder, useValue: new FakeImageEncoder() },
    ],
  });
  const fixture = TestBed.createComponent(App);
  const httpMock = TestBed.inject(HttpTestingController);
  const router = TestBed.inject(Router);
  await answerSession(httpMock, sessionBody);

  const navigation = await router.navigateByUrl(url).then(
    () => 'arrivé',
    (error: unknown) => error,
  );
  fixture.detectChanges();
  const root = fixture.nativeElement as HTMLElement;
  return { navigation, root, router, view: within(root), fixture, httpMock };
};

const startAppAt = async (
  url: string,
  sessionBody: object | null = null,
  served: readonly object[] = catalogue,
) => {
  const booted = await bootAppAt(url, sessionBody);
  const { fixture, httpMock } = booted;
  const answerCatalogue = async (): Promise<void> => {
    TestBed.tick();
    for (const req of httpMock.match({ method: 'GET', url: '/api/recipes' })) {
      req.flush(served);
    }
    for (const req of httpMock.match(GROUPS)) req.flush([]);
    for (const req of httpMock.match(isUnreadMessagesRead)) req.flush(anUnreadCount());
    await answerAccountFavorites(httpMock);
  };
  await answerCatalogue();
  await fixture.whenStable();
  const settle = async (): Promise<void> => {
    await answerCatalogue();
    await fixture.whenStable();
  };

  return { ...booted, settle };
};

const SCREENS = [
  '/',
  '/connexion',
  '/connexion?error=INVALID_TOKEN',
  '/inscription',
  '/mot-de-passe-oublie',
  '/reinitialiser-mot-de-passe?token=jeton-7f3a9c',
  '/reinitialiser-mot-de-passe?error=INVALID_TOKEN',
];

describe('App — shell routé', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it.each(SCREENS)(
    'expose une seule région main, banner et contentinfo sur %s',
    async (url: string) => {
      const { navigation, router, view } = await startAppAt(url);

      expect(navigation).toBe('arrivé');
      expect(pathOf(router.url)).toBe(pathOf(url));
      expect(view.getAllByRole('main')).toHaveLength(1);
      expect(view.getAllByRole('banner')).toHaveLength(1);
      expect(view.getAllByRole('contentinfo')).toHaveLength(1);
    },
  );

  it.each(SCREENS)(
    'met « Aller au contenu » au premier Tab et y place le focus sans changer d’adresse sur %s',
    async (url: string) => {
      const { router, view } = await startAppAt(url);
      const before = router.url;
      // Repart du haut du document, comme à l'arrivée sur la page.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();

      await userEvent.tab();
      const skip = view.getByRole('link', { name: 'Aller au contenu' });
      expect(document.activeElement).toBe(skip);
      await userEvent.keyboard('{Enter}');

      expect(document.activeElement).toBe(view.getByRole('main'));
      expect(router.url).toBe(before);
    },
  );

  it('affiche le catalogue dans la région principale sur /', async () => {
    const { view } = await startAppAt('/', aSessionBody());

    const main = view.getByRole('main');
    expect(within(main).getByRole('heading', { level: 1, name: heroTitle })).toBeTruthy();
  });

  it('affiche la page de connexion à la place du catalogue sur /connexion', async () => {
    const { navigation, view } = await startAppAt('/connexion');

    expect(navigation).toBe('arrivé');
    const main = view.getByRole('main');
    expect(
      within(main)
        .getAllByRole('heading', { level: 1 })
        .map((h) => h.textContent.trim()),
    ).toEqual(['Connexion']);
  });

  it('ramène une adresse inconnue au catalogue', async () => {
    const { navigation, router } = await startAppAt('/page-inexistante');

    expect(navigation).toBe('arrivé');
    expect(router.url).toBe('/');
  });

  it('charge le catalogue sans import différé et la connexion à la demande', () => {
    const catalogRoute = routes.find((route) => route.path === '');
    const signInRoute = routes.find((route) => route.path === 'connexion');

    expect(catalogRoute?.component).toBeDefined();
    expect(catalogRoute?.loadComponent).toBeUndefined();
    expect(signInRoute?.loadComponent).toBeDefined();
  });

  it.each([
    ['inscription', 'Créer un compte'],
    ['mot-de-passe-oublie', 'Mot de passe oublié'],
    ['reinitialiser-mot-de-passe', 'Nouveau mot de passe'],
  ])(
    'charge l’écran /%s à la demande et l’affiche seul dans la région principale',
    async (path: string, title: string) => {
      const route = routes.find((candidate) => candidate.path === path);
      const { navigation, view } = await startAppAt(`/${path}?token=jeton-7f3a9c`);

      expect(route?.loadComponent).toBeDefined();
      expect(route?.component).toBeUndefined();
      expect(navigation).toBe('arrivé');
      expect(
        within(view.getByRole('main'))
          .getAllByRole('heading', { level: 1 })
          .map((h) => h.textContent.trim()),
      ).toEqual([title]);
    },
  );

  it.each(SCREENS)(
    'ne présente aucune violation WCAG 2.2 AA détectable par axe sur %s',
    async (url: string) => {
      const { navigation, router, root } = await startAppAt(url);

      expect(navigation).toBe('arrivé');
      expect(pathOf(router.url)).toBe(pathOf(url));
      const results = await axe.run(root, AXE_OPTIONS);
      expect(
        results.violations.map(
          (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
        ),
      ).toEqual([]);
    },
  );
});

const liveRegions = (root: HTMLElement) => {
  const view = within(root);
  return {
    status: view.queryAllByRole('status'),
    alert: view.queryAllByRole('alert'),
    announcing: [...root.querySelectorAll('[aria-live]')],
  };
};

const toastRegions = (root: HTMLElement) => {
  const stack = root.querySelector<HTMLElement>('app-toast-stack');
  if (stack === null) throw new Error('app-toast-stack absent du shell');
  return liveRegions(stack);
};

const textsOf = (elements: readonly Element[]) =>
  elements.map((element) => element.textContent.trim());

const MARMITON_SAMPLE = 'Tarte aux poireaux & lardons (Marmiton)';
const STUDIO = /RECETTEFLIX\s+STUDIO/;

describe('App — régions live partagées', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('expose une région de statut et une région d’alerte, vides, dans le shell sur /', async () => {
    const { root } = await startAppAt('/');

    const { status, alert, announcing } = toastRegions(root);
    expect(textsOf(status)).toEqual(['']);
    expect(textsOf(alert)).toEqual(['']);
    expect(status.map((region) => region.getAttribute('aria-live'))).toEqual(['polite']);
    expect(alert.map((region) => region.getAttribute('aria-live'))).toEqual(['assertive']);
    expect([...status, ...alert].map((region) => region.getAttribute('aria-atomic'))).toEqual([
      'true',
      'true',
    ]);
    expect(announcing).toHaveLength(2);
  });

  it('annonce une erreur dans la seule région d’alerte, sans toucher au statut', async () => {
    const { root, fixture } = await startAppAt('/');
    const before = toastRegions(root);

    TestBed.inject(NotificationStore).notify({
      kind: 'error',
      text: 'Le service est indisponible. Réessayez plus tard.',
    });
    await fixture.whenStable();

    const after = toastRegions(root);
    expect(after.alert).toEqual(before.alert);
    expect(after.status).toEqual(before.status);
    expect(textsOf(after.alert)).toEqual([
      'Erreur : Le service est indisponible. Réessayez plus tard.',
    ]);
    expect(textsOf(after.status)).toEqual(['']);
  });

  it('annonce une information dans la seule région de statut, sans toucher à l’alerte', async () => {
    const { root, fixture } = await startAppAt('/');
    const before = toastRegions(root);

    TestBed.inject(NotificationStore).notify({ kind: 'info', text: 'Recette enregistrée.' });
    await fixture.whenStable();

    const after = toastRegions(root);
    expect(after.status).toEqual(before.status);
    expect(after.alert).toEqual(before.alert);
    expect(textsOf(after.status)).toEqual(['Information : Recette enregistrée.']);
    expect(textsOf(after.alert)).toEqual(['']);
  });

  it('montre la notice dans la pile visible du shell et la retire à la fermeture', async () => {
    const { root, view, fixture } = await startAppAt('/');

    TestBed.inject(NotificationStore).notify({ kind: 'info', text: 'Recette enregistrée.' });
    await fixture.whenStable();
    const stack = view.getByRole('list', { name: 'Notifications' });
    const shown = within(stack)
      .getAllByRole('listitem')
      .map((toast) => toast.textContent.replace(/\s+/g, ' ').trim());
    await userEvent.click(within(stack).getByRole('button', { name: 'Fermer la notification' }));
    await fixture.whenStable();

    expect(shown).toEqual(['Information : Recette enregistrée.']);
    expect(view.queryByRole('list', { name: 'Notifications' })).toBeNull();
    expect(textsOf(toastRegions(root).status)).toEqual(['']);
  });

  it('ajoute sur / une seule région de résultats, vide, propre au catalogue', async () => {
    const { root, view } = await startAppAt('/');

    const shell = toastRegions(root).status;
    const outsideShell = liveRegions(root).status.filter((region) => !shell.includes(region));
    expect(outsideShell.map((region) => view.getByRole('main').contains(region))).toEqual([true]);
    expect(textsOf(outsideShell)).toEqual(['']);
  });

  it('garde le compte de résultats et la notice chacun dans sa région', async () => {
    const { root, fixture } = await startAppAt('/');
    const shell = toastRegions(root).status;
    const catalogRegions = () =>
      liveRegions(root).status.filter((region) => !shell.includes(region));

    TestBed.inject(RecipeService).setSearchQuery(heroTitle);
    await fixture.whenStable();
    TestBed.inject(NotificationStore).notify({ kind: 'info', text: 'Recette enregistrée.' });
    await fixture.whenStable();

    expect(textsOf(catalogRegions())).toEqual(['1 recette trouvée']);
    expect(textsOf(toastRegions(root).status)).toEqual(['Information : Recette enregistrée.']);
  });

  it('ne présente aucune violation axe sur / avec un message affiché', async () => {
    const { root, fixture } = await startAppAt('/');

    TestBed.inject(NotificationStore).notify({
      kind: 'error',
      text: 'Cette action ne vous est pas autorisée.',
    });
    await fixture.whenStable();

    const results = await axe.run(root, AXE_OPTIONS);
    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});

describe('App — écritures refusées depuis la fenêtre d’ajout', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  const openStudio = () => startAppAt('/recettes/nouvelle', aSessionBody());

  it('annonce le refus d’un import et ne remplit pas le formulaire avec un échantillon', async () => {
    const { root, view, settle, httpMock } = await openStudio();

    await userEvent.click(view.getByRole('button', { name: MARMITON_SAMPLE }));
    refuse(401, { type: 'about:blank', title: 'Authentification requise', status: 401 })(
      httpMock.expectOne({ method: 'POST', url: '/api/recipes/import-url' }),
    );
    await settle();

    const regions = toastRegions(root);
    expect(textsOf(regions.status)).toEqual([
      'Avertissement : Votre session a expiré. Connectez-vous pour continuer.',
    ]);
    expect(textsOf(regions.alert)).toEqual(['']);
    expect(view.getByLabelText('Titre de la recette *')).toHaveProperty('value', '');
  });

  it('garde la fenêtre ouverte et la saisie quand la publication est refusée', async () => {
    const { root, view, fixture, httpMock } = await openStudio();
    const extracted = aCreateRecipeInput({ title: 'Tarte aux poireaux de Mamie' });
    await userEvent.click(view.getByRole('button', { name: MARMITON_SAMPLE }));
    httpMock.expectOne({ method: 'POST', url: '/api/recipes/import-url' }).flush(extracted);
    await fixture.whenStable();

    await userEvent.click(view.getByRole('button', { name: 'Publier sur RecetteFlix' }));
    tooManyAttempts(httpMock.expectOne({ method: 'POST', url: '/api/recipes' }));
    await fixture.whenStable();

    const regions = toastRegions(root);
    expect(textsOf(regions.status)).toEqual([
      'Avertissement : Trop de requêtes. Réessayez dans 30 secondes.',
    ]);
    expect(textsOf(regions.alert)).toEqual(['']);
    expect(view.getByRole('heading', { name: STUDIO })).toBeTruthy();
    expect(view.getByLabelText('Titre de la recette *')).toHaveProperty(
      'value',
      'Tarte aux poireaux de Mamie',
    );
    expect(
      TestBed.inject(RecipeService)
        .recipes()
        .map((recipe) => recipe.id),
    ).toEqual(catalogue.map((recipe) => recipe.id));
  });

  it('ferme la fenêtre, montre la recette une fois créée par le serveur et l’annonce', async () => {
    const { root, view, fixture, httpMock } = await openStudio();
    const extracted = aCreateRecipeInput({ title: 'Tarte aux poireaux de Mamie' });
    await userEvent.click(view.getByRole('button', { name: MARMITON_SAMPLE }));
    httpMock.expectOne({ method: 'POST', url: '/api/recipes/import-url' }).flush(extracted);
    await fixture.whenStable();

    await userEvent.click(view.getByRole('button', { name: 'Publier sur RecetteFlix' }));
    const req = httpMock.expectOne({ method: 'POST', url: '/api/recipes' });
    expect(view.getByRole('heading', { name: STUDIO })).toBeTruthy();
    req.flush(aRecipe({ id: 'r-serveur-7', title: 'Tarte aux poireaux de Mamie' }), {
      status: 201,
      statusText: 'Created',
    });
    await fixture.whenStable();

    expect(view.queryByRole('heading', { name: STUDIO })).toBeNull();
    expect(
      TestBed.inject(RecipeService)
        .recipes()
        .map((recipe) => recipe.id),
    ).toEqual(['r-serveur-7', ...catalogue.map((recipe) => recipe.id)]);
    expect(textsOf(toastRegions(root).status)).toEqual([
      'Succès : Recette « Tarte aux poireaux de Mamie » ajoutée au catalogue.',
    ]);
  });
});

const ADD_RECIPE = 'Créer Recette';
const SIGN_IN_TARGET = '/connexion?returnUrl=%2Frecettes%2Fnouvelle';
const LIST = { method: 'GET', url: '/api/recipes' };
const studioIn = (root: HTMLElement) => within(root).queryByRole('dialog', { name: STUDIO });
const focusIsInside = (element: HTMLElement | null) =>
  element?.contains(document.activeElement) === true;

describe('App — fenêtre d’ajout pilotée par la route', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('envoie un visiteur anonyme se connecter avant d’ouvrir la fenêtre d’ajout', async () => {
    const { router, view, root } = await startAppAt('/recettes/nouvelle');

    expect(router.url).toBe(SIGN_IN_TARGET);
    expect(
      within(view.getByRole('main'))
        .getAllByRole('heading', { level: 1 })
        .map((h) => h.textContent.trim()),
    ).toEqual(['Connexion']);
    expect(studioIn(root)).toBeNull();
  });

  it('ouvre la fenêtre d’ajout par-dessus le catalogue pour un utilisateur connecté', async () => {
    const { router, view, root } = await startAppAt('/recettes/nouvelle', aSessionBody());

    expect(router.url).toBe('/recettes/nouvelle');
    expect(studioIn(root)?.getAttribute('aria-modal')).toBe('true');
    expect(
      within(view.getByRole('main')).getByRole('heading', { level: 1, name: heroTitle }),
    ).toBeTruthy();
  });

  it('place le focus dans la fenêtre d’ajout à son ouverture', async () => {
    const { root } = await startAppAt('/recettes/nouvelle', aSessionBody());

    expect(focusIsInside(studioIn(root))).toBe(true);
  });

  it.each([
    [
      'le bouton « Fermer »',
      (dialog: HTMLElement) =>
        userEvent.click(within(dialog).getByRole('button', { name: 'Fermer' })),
    ],
    [
      'le bouton « Annuler »',
      (dialog: HTMLElement) =>
        userEvent.click(within(dialog).getByRole('button', { name: 'Annuler' })),
    ],
    [
      'la touche Échap',
      async () => {
        await userEvent.keyboard('{Escape}');
      },
    ],
  ])(
    'revient au catalogue quand on ferme la fenêtre d’ajout par %s',
    async (_case: string, close: (dialog: HTMLElement) => Promise<void>) => {
      const { router, root, view, settle } = await startAppAt('/recettes/nouvelle', aSessionBody());
      const dialog = view.getByRole('dialog', { name: STUDIO });

      await close(dialog);
      await settle();

      await vi.waitFor(() => {
        expect(router.url).toBe('/');
      });
      await settle();
      expect(studioIn(root)).toBeNull();
      expect(
        within(view.getByRole('main')).getByRole('heading', { level: 1, name: heroTitle }),
      ).toBeTruthy();
    },
  );

  it('rend le focus à « Créer Recette » quand la fenêtre ouverte depuis la barre se ferme', async () => {
    const { router, root, view, settle } = await startAppAt('/', aSessionBody());
    const addRecipe = view.getByRole('link', { name: ADD_RECIPE });

    await userEvent.click(addRecipe);
    await vi.waitFor(() => {
      expect(router.url).toBe('/recettes/nouvelle');
    });
    await settle();
    const dialog = view.getByRole('dialog', { name: STUDIO });
    expect(focusIsInside(dialog)).toBe(true);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Annuler' }));
    await vi.waitFor(() => {
      expect(router.url).toBe('/');
    });
    await settle();

    expect(studioIn(root)).toBeNull();
    expect(document.activeElement).toBe(addRecipe);
  });

  it('rend le focus au lien de l’état vide quand la fenêtre ouverte depuis ce lien se ferme', async () => {
    const { router, root, view, fixture, settle } = await startAppAt('/', aSessionBody());
    TestBed.inject(RecipeService).setSearchQuery('introuvable');
    await fixture.whenStable();
    const saveRecipe = view.getByRole('link', { name: '+ Enregistrer cette recette' });

    await userEvent.click(saveRecipe);
    await vi.waitFor(() => {
      expect(router.url).toBe('/recettes/nouvelle');
    });
    await settle();
    expect(focusIsInside(view.getByRole('dialog', { name: STUDIO }))).toBe(true);
    await userEvent.keyboard('{Escape}');
    await vi.waitFor(() => {
      expect(router.url).toBe('/');
    });
    await settle();

    expect(studioIn(root)).toBeNull();
    expect(document.activeElement).toBe(saveRecipe);
  });

  it('revient au catalogue quand on clique sur le fond de la fenêtre d’ajout', async () => {
    const { router, root, view, settle } = await startAppAt('/recettes/nouvelle', aSessionBody());
    const backdrop = view.getByRole('dialog', { name: STUDIO }).parentElement;

    if (backdrop === null) throw new Error('fenêtre d’ajout sans fond');
    await userEvent.click(backdrop);
    await vi.waitFor(() => {
      expect(router.url).toBe('/');
    });
    await settle();

    expect(studioIn(root)).toBeNull();
  });

  it('garde la fenêtre d’ajout ouverte quand on clique dans son contenu', async () => {
    const { router, root, view, settle } = await startAppAt('/recettes/nouvelle', aSessionBody());
    const dialog = view.getByRole('dialog', { name: STUDIO });

    await userEvent.click(within(dialog).getByRole('heading', { name: STUDIO }));
    await settle();

    expect(router.url).toBe('/recettes/nouvelle');
    expect(studioIn(root)).toBe(dialog);
  });

  it('ne présente aucune violation WCAG 2.2 AA détectable par axe sur /recettes/nouvelle', async () => {
    const { router, root } = await startAppAt('/recettes/nouvelle', aSessionBody());

    expect(router.url).toBe('/recettes/nouvelle');
    expect(studioIn(root)).not.toBeNull();
    const results = await axe.run(root, AXE_OPTIONS);
    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});

describe('App — un visiteur qui veut ajouter une recette', () => {
  const SIGN_IN = { method: 'POST', url: '/api/auth/sign-in/email' };

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('se connecte puis arrive sur la fenêtre d’ajout, catalogue rechargé pour lui', async () => {
    const { router, root, view, fixture, httpMock } = await startAppAt('/');

    await userEvent.click(view.getByRole('link', { name: ADD_RECIPE }));
    await vi.waitFor(() => {
      expect(router.url).toBe(SIGN_IN_TARGET);
    });
    await fixture.whenStable();
    const main = within(view.getByRole('main'));
    await main.findByRole('heading', { level: 1, name: 'Connexion' });
    await userEvent.type(main.getByLabelText('Email'), 'ana@example.com');
    await userEvent.type(main.getByLabelText('Mot de passe'), 'pates-au-pistou-du-dimanche');
    await userEvent.click(main.getByRole('button', { name: 'Se connecter' }));
    httpMock.expectOne(SIGN_IN).flush(aSignInResponse());
    await fixture.whenStable();
    httpMock.expectOne(GET_SESSION).flush(aSessionBody());
    await vi.waitFor(() => {
      expect(router.url).toBe('/recettes/nouvelle');
    });
    TestBed.tick();
    const reloads = httpMock.match(LIST);
    for (const req of reloads) req.flush(catalogue);
    for (const req of httpMock.match(GROUPS)) req.flush([]);
    for (const req of httpMock.match(isUnreadMessagesRead)) req.flush(anUnreadCount());
    await fixture.whenStable();

    expect(reloads).toHaveLength(1);
    const dialog = await within(root).findByRole('dialog', { name: STUDIO });
    expect(focusIsInside(dialog)).toBe(true);
  });
});

describe('App — un visiteur qui crée son carnet de famille', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('ouvre l’inscription depuis l’accueil, en gardant le retour vers les groupes jusqu’à la connexion', async () => {
    const { router, view } = await startAppAt('/');

    await userEvent.click(
      within(view.getByRole('main')).getByRole('link', {
        name: 'Créer mon carnet de famille',
      }),
    );
    const main = within(view.getByRole('main'));
    await main.findByRole('heading', { level: 1, name: 'Créer un compte' });

    expect({
      url: router.url,
      signIn: main.getByRole('link', { name: 'Se connecter' }).getAttribute('href'),
    }).toEqual({
      url: '/inscription?returnUrl=%2Fgroupes',
      signIn: '/connexion?returnUrl=%2Fgroupes',
    });
  });
});

describe('App — titre du document', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it.each([
    ['/', 'RecetteFlix | Les recettes de votre famille, au même endroit'],
    ['/connexion', 'Connexion | RecetteFlix'],
    ['/inscription', 'Inscription | RecetteFlix'],
  ])('nomme le document à l’arrivée sur %s', async (url, title) => {
    await startAppAt(url);

    expect(document.title).toBe(title);
  });

  it('remet le titre de l’accueil en revenant d’une autre page', async () => {
    const { router, settle } = await startAppAt('/connexion');

    await router.navigateByUrl('/');
    await settle();

    expect(document.title).toBe('RecetteFlix | Les recettes de votre famille, au même endroit');
  });
});

describe('App — écrans d’authentification pour un utilisateur connecté', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it.each(['/connexion', '/connexion/second-facteur', '/inscription', '/mot-de-passe-oublie'])(
    'ramène un utilisateur connecté de %s au catalogue',
    async (url: string) => {
      const { router, view } = await startAppAt(url, aSessionBody());

      expect(router.url).toBe('/');
      expect(
        within(view.getByRole('main')).getByRole('heading', { level: 1, name: heroTitle }),
      ).toBeTruthy();
    },
  );

  it.each([
    ['/connexion?returnUrl=%2Frecettes%2Fnouvelle', '/recettes/nouvelle'],
    ['/inscription?returnUrl=%2Frecettes%2Fnouvelle', '/recettes/nouvelle'],
    ['/connexion?returnUrl=https%3A%2F%2Fevil.example', '/'],
    ['/inscription?returnUrl=%2F%2Fevil.example', '/'],
  ])(
    'renvoie un utilisateur connecté de %s vers l’intention validée %s',
    async (url: string, expected: string) => {
      const { router } = await startAppAt(url, aSessionBody());

      expect(router.url).toBe(expected);
    },
  );

  it('laisse un utilisateur connecté ouvrir un lien de réinitialisation', async () => {
    const { router, view } = await startAppAt(
      '/reinitialiser-mot-de-passe?token=jeton-7f3a9c',
      aSessionBody(),
    );

    expect(pathOf(router.url)).toBe('/reinitialiser-mot-de-passe');
    expect(
      within(view.getByRole('main'))
        .getAllByRole('heading', { level: 1 })
        .map((h) => h.textContent.trim()),
    ).toEqual(['Nouveau mot de passe']);
  });
});

const EMPTY_TITLE = 'Le catalogue attend sa première recette';
const LOADING_STATUS = 'Chargement des recettes…';
const IMPORT_FIELD = /^Importer depuis un lien/;
const SIGN_UP_TARGET = '/inscription?returnUrl=%2Frecettes%2Fnouvelle';
const axeViolations = async (root: HTMLElement) =>
  (await axe.run(root, AXE_OPTIONS)).violations.map(
    (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );
const busyElementsIn = (main: HTMLElement) =>
  [main, ...main.querySelectorAll('[aria-busy]')].filter(
    (element) => element.getAttribute('aria-busy') === 'true',
  );

describe('App — accueil pendant le chargement du catalogue', () => {
  const startLoading = async (sessionBody: object | null = null) => {
    const booted = await bootAppAt('/', sessionBody);
    TestBed.tick();
    const respond = async (body: readonly object[]): Promise<void> => {
      booted.httpMock.expectOne(LIST).flush(body);
      for (const req of booted.httpMock.match(isUnreadMessagesRead)) req.flush(anUnreadCount());
      await answerAccountFavorites(booted.httpMock);
      await booted.fixture.whenStable();
    };
    return { ...booted, respond };
  };

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('marque la région principale occupée et annonce le chargement dans un statut', async () => {
    const { view, respond } = await startLoading();
    const mains = view.getAllByRole('main');
    const main = view.getByRole('main');
    const status = within(main).getByText(LOADING_STATUS).closest('[role="status"]');
    const busy = status?.closest('[aria-busy="true"]') ?? null;

    expect(mains).toHaveLength(1);
    expect(status).not.toBeNull();
    expect(busy !== null && main.contains(busy)).toBe(true);
    await respond([]);
    expect(busyElementsIn(main)).toEqual([]);
  });

  it('ne donne aux technologies d’assistance que le statut, le squelette restant décoratif', async () => {
    const { view, respond } = await startLoading();
    const main = view.getByRole('main');
    const status = within(main).getByText(LOADING_STATUS);

    expect(main.textContent.replace(/\s+/g, ' ').trim()).toBe(LOADING_STATUS);
    expect(main.querySelectorAll('[aria-hidden="true"]').length).toBeGreaterThan(0);
    expect(status.closest('[aria-hidden="true"]')).toBeNull();
    expect(within(main).queryAllByRole('heading')).toEqual([]);
    await respond([]);
  });

  it('n’anime le squelette que hors préférence de mouvement réduit', async () => {
    const { view, respond } = await startLoading();
    const main = view.getByRole('main');
    const animated = [...main.querySelectorAll('[class*="animate-"]')];
    const unguarded = animated.filter((element) => {
      const tokens = [...element.classList];
      return (
        tokens.some((token) => /^animate-(?!none\b)/.test(token)) &&
        !tokens.includes('motion-reduce:animate-none')
      );
    });

    expect(animated.length).toBeGreaterThan(0);
    expect(unguarded).toEqual([]);
    await respond([]);
  });

  it.each([
    ['visiteur', null],
    ['connecté', aSessionBody()],
  ])(
    'ne présente aucune violation WCAG 2.2 AA détectable par axe pendant le chargement (%s)',
    async (_case: string, sessionBody: object | null) => {
      const { root, view, respond } = await startLoading(sessionBody);
      const shownStatus = within(view.getByRole('main')).queryAllByText(LOADING_STATUS);

      const violations = await axeViolations(root);

      expect(shownStatus).toHaveLength(1);
      expect(violations).toEqual([]);
      await respond([]);
    },
  );
});

describe('App — accueil quand le catalogue est vide', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it.each([
    ['visiteur', null],
    ['connecté', aSessionBody()],
  ])(
    'expose une seule région main et un seul titre de niveau 1 (%s)',
    async (_case: string, sessionBody: object | null) => {
      const { view } = await startAppAt('/', sessionBody, []);

      expect(view.getAllByRole('main')).toHaveLength(1);
      expect(view.queryAllByRole('heading', { level: 1 }).map((h) => h.textContent.trim())).toEqual(
        [EMPTY_TITLE],
      );
    },
  );

  it.each([
    ['visiteur', null],
    ['connecté', aSessionBody()],
  ])(
    'ne présente aucune violation WCAG 2.2 AA détectable par axe (%s)',
    async (_case: string, sessionBody: object | null) => {
      const { root, view } = await startAppAt('/', sessionBody, []);
      const emptyTitle = within(view.getByRole('main')).queryAllByRole('heading', {
        level: 1,
        name: EMPTY_TITLE,
      });

      const violations = await axeViolations(root);

      expect(emptyTitle).toHaveLength(1);
      expect(violations).toEqual([]);
    },
  );

  it('ouvre la fenêtre d’ajout quand l’utilisateur connecté clique « Créer ma première recette »', async () => {
    const { router, root, view, settle } = await startAppAt('/', aSessionBody(), []);

    await userEvent.click(
      within(view.getByRole('main')).getByRole('link', { name: 'Créer ma première recette' }),
    );
    await vi.waitFor(() => {
      expect(router.url).toBe('/recettes/nouvelle');
    });
    await settle();

    expect(focusIsInside(studioIn(root))).toBe(true);
  });

  it('ouvre la fenêtre d’ajout champ d’import focalisé quand on clique « Importer depuis un site »', async () => {
    const { router, root, view, settle } = await startAppAt('/', aSessionBody(), []);

    await userEvent.click(
      within(view.getByRole('main')).getByRole('link', { name: 'Importer depuis un site' }),
    );
    await vi.waitFor(() => {
      expect(router.url).toBe('/recettes/nouvelle?import=1');
    });
    await settle();

    const dialog = studioIn(root);
    expect(dialog).not.toBeNull();
    expect(document.activeElement).toBe(
      dialog === null ? null : within(dialog).queryByRole('textbox', { name: IMPORT_FIELD }),
    );
  });

  it.each([
    ['Se connecter pour publier', SIGN_IN_TARGET, 'Connexion'],
    ['Créer un compte', SIGN_UP_TARGET, 'Créer un compte'],
  ])(
    'mène le visiteur qui clique « %s » vers %s',
    async (name: string, target: string, title: string) => {
      const { router, view, fixture } = await startAppAt('/', null, []);

      await userEvent.click(within(view.getByRole('main')).getByRole('link', { name }));
      await vi.waitFor(() => {
        expect(router.url).toBe(target);
      });
      await fixture.whenStable();

      const main = within(view.getByRole('main'));
      await main.findByRole('heading', { level: 1, name: title });
      expect(main.getAllByRole('heading', { level: 1 }).map((h) => h.textContent.trim())).toEqual([
        title,
      ]);
    },
  );
});

describe('App — fenêtre d’ajout ouverte en mode import', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('focalise le champ « Importer depuis un lien » à l’ouverture par /recettes/nouvelle?import=1', async () => {
    const { router, root } = await startAppAt('/recettes/nouvelle?import=1', aSessionBody());

    const dialog = studioIn(root);
    expect(router.url).toBe('/recettes/nouvelle?import=1');
    expect(dialog).not.toBeNull();
    expect(document.activeElement).toBe(
      dialog === null ? null : within(dialog).queryByRole('textbox', { name: IMPORT_FIELD }),
    );
  });

  it('nomme le champ d’import par son libellé dans la fenêtre d’ajout ouverte normalement', async () => {
    const { root } = await startAppAt('/recettes/nouvelle', aSessionBody());

    const dialog = studioIn(root);
    expect(
      dialog === null ? [] : within(dialog).queryAllByRole('textbox', { name: IMPORT_FIELD }),
    ).toHaveLength(1);
    expect(document.activeElement).toBe(dialog);
  });
});

describe('App — critères du catalogue portés par l’adresse', () => {
  const mainOf = (root: HTMLElement) => within(within(root).getByRole('main'));
  const headingsIn = (root: HTMLElement, level: number) =>
    mainOf(root)
      .queryAllByRole('heading', { level })
      .map((heading) => heading.textContent.trim());

  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('n’affiche à l’arrivée que les recettes qui satisfont les trois critères', async () => {
    const { root } = await startAppAt(ALL_THREE_CRITERIA_URL, null, CRITERIA_CATALOGUE);

    expect(headingsIn(root, 1)).toEqual(['Toutes les recettes']);
    expect(headingsIn(root, 3)).toEqual(['Salade de lentilles', 'Spaghetti cacio e pepe']);
  });

  it('montre le catalogue non filtré pour des critères invalides', async () => {
    const { root } = await startAppAt(
      '/?temps=25&difficulte=zz',
      aSessionBody(),
      CRITERIA_CATALOGUE,
    );

    expect(headingsIn(root, 1)).toEqual(['Salade de lentilles']);
    expect(new Set(headingsIn(root, 3))).toEqual(
      new Set(CRITERIA_CATALOGUE.map((recipe) => recipe.title)),
    );
  });

  it('n’écrit aucun critère dans le stockage du navigateur', async () => {
    await startAppAt(ALL_THREE_CRITERIA_URL, null, CRITERIA_CATALOGUE);

    expect(browserStorageSnapshot()).not.toMatch(
      /temps|difficulte|vegetarien|maxTotalMinutes|difficulties|vegetarianOnly/,
    );
  });

  it('ne recopie pas le jeton de réinitialisation du mot de passe dans l’adresse du catalogue', async () => {
    const { router, settle } = await startAppAt(
      '/reinitialiser-mot-de-passe?token=jeton-7f3a9c',
      null,
      CRITERIA_CATALOGUE,
    );

    TestBed.inject(CatalogFacade).resetFilters();
    await vi.waitFor(() => {
      expect(router.url.split(/[?#]/)[0]).toBe('/');
    });
    await settle();

    expect(router.url).toBe('/');
  });

  it('ne présente aucune violation axe sur le catalogue, panneau « Filtres » ouvert', async () => {
    const { root, view, fixture } = await startAppAt(
      ALL_THREE_CRITERIA_URL,
      null,
      CRITERIA_CATALOGUE,
    );

    await userEvent.click(view.getByRole('button', { name: 'Filtres, 3 actifs' }));
    await fixture.whenStable();
    const results = await axe.run(root, AXE_OPTIONS);

    expect(
      view.getByRole('button', { name: 'Filtres, 3 actifs' }).getAttribute('aria-expanded'),
    ).toBe('true');
    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});
