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
import { pathOf } from './features/auth/testing/auth-page.harness';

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
  await fixture.whenStable();
  for (const req of httpMock.match({ method: 'GET', url: '/api/auth/get-session' })) {
    req.flush(null);
  }
  for (const req of httpMock.match({ method: 'GET', url: '/api/recipes' })) {
    req.flush(catalogue);
  }
  await fixture.whenStable();

  const root = fixture.nativeElement as HTMLElement;
  return { navigation, root, router, view: within(root) };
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
