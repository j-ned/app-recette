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
import { pathOf, refuse, tooManyAttempts } from './features/auth/testing/auth-page.harness';
import userEvent from '@testing-library/user-event';
import { NotificationStore } from './core/notifications/notification-store';
import { RecipeService } from './core/services/recipe.service';
import { aCreateRecipeInput, aRecipe } from './features/recipes/testing/recipe.builder';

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
    TestBed.tick();
    TestBed.inject(HttpTestingController)
      .expectOne({ method: 'GET', url: '/api/recipes' })
      .flush([]);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.textContent).toContain('RECETTE');
  });
});

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const catalogue = INITIAL_RECIPES.slice(0, 1).map((recipe) => ({ ...recipe, canEdit: false }));
const heroTitle = catalogue.at(0)?.title ?? '';

const startAppAt = async (url: string) => {
  TestBed.configureTestingModule({
    providers: [
      provideRouter(routes),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: RecipeGateway, useClass: HttpRecipeGateway },
      { provide: AuthGateway, useClass: HttpAuthGateway },
    ],
  });
  const fixture = TestBed.createComponent(App);
  const httpMock = TestBed.inject(HttpTestingController);
  const router = TestBed.inject(Router);

  const navigation = await router.navigateByUrl(url).then(
    () => 'arrivé',
    (error: unknown) => error,
  );
  fixture.detectChanges();
  TestBed.tick();
  for (const req of httpMock.match({ method: 'GET', url: '/api/auth/get-session' })) {
    req.flush(null);
  }
  for (const req of httpMock.match({ method: 'GET', url: '/api/recipes' })) {
    req.flush(catalogue);
  }
  await fixture.whenStable();

  const root = fixture.nativeElement as HTMLElement;
  return { navigation, root, router, view: within(root), fixture, httpMock };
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

  it('affiche le catalogue dans la région principale sur /', async () => {
    const { view } = await startAppAt('/');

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
      const results = await axe.run(root, { runOnly: { type: 'tag', values: WCAG_22_AA } });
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

    const { status, alert, announcing } = liveRegions(root);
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
    const before = liveRegions(root);

    TestBed.inject(NotificationStore).notify(
      'error',
      'Le service est indisponible. Réessayez plus tard.',
    );
    await fixture.whenStable();

    const after = liveRegions(root);
    expect(after.alert).toEqual(before.alert);
    expect(after.status).toEqual(before.status);
    expect(textsOf(after.alert)).toEqual(['Le service est indisponible. Réessayez plus tard.']);
    expect(textsOf(after.status)).toEqual(['']);
  });

  it('annonce une information dans la seule région de statut, sans toucher à l’alerte', async () => {
    const { root, fixture } = await startAppAt('/');
    const before = liveRegions(root);

    TestBed.inject(NotificationStore).notify('info', 'Recette enregistrée.');
    await fixture.whenStable();

    const after = liveRegions(root);
    expect(after.status).toEqual(before.status);
    expect(after.alert).toEqual(before.alert);
    expect(textsOf(after.status)).toEqual(['Recette enregistrée.']);
    expect(textsOf(after.alert)).toEqual(['']);
  });

  it('ne présente aucune violation axe sur / avec un message affiché', async () => {
    const { root, fixture } = await startAppAt('/');

    TestBed.inject(NotificationStore).notify('error', 'Cette action ne vous est pas autorisée.');
    await fixture.whenStable();

    const results = await axe.run(root, { runOnly: { type: 'tag', values: WCAG_22_AA } });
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

  const openStudio = async () => {
    const app = await startAppAt('/');
    TestBed.inject(RecipeService).openAddModal();
    await app.fixture.whenStable();
    return app;
  };

  it('annonce le refus d’un import et ne remplit pas le formulaire avec un échantillon', async () => {
    const { root, view, fixture, httpMock } = await openStudio();

    await userEvent.click(view.getByRole('button', { name: MARMITON_SAMPLE }));
    refuse(401, { type: 'about:blank', title: 'Authentification requise', status: 401 })(
      httpMock.expectOne({ method: 'POST', url: '/api/recipes/import-url' }),
    );
    await fixture.whenStable();

    expect(textsOf(liveRegions(root).alert)).toEqual([
      'Votre session a expiré. Connectez-vous pour continuer.',
    ]);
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

    expect(textsOf(liveRegions(root).alert)).toEqual([
      'Trop de requêtes. Réessayez dans 30 secondes.',
    ]);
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

  it('ferme la fenêtre et montre la recette une fois créée par le serveur', async () => {
    const { view, fixture, httpMock } = await openStudio();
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
  });
});
