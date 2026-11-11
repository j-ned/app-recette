import { TestBed } from '@angular/core/testing';
import { Location } from '@angular/common';
import { SpyLocation, provideLocationMocks } from '@angular/common/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter, type Routes } from '@angular/router';
import { render, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { CatalogFilters } from './catalog-filters';
import { RecipeService } from '../../../core/services/recipe.service';
import { ProfileService } from '../../../core/services/profile.service';
import { RecipeGateway } from '../domain/gateways/recipe.gateway';
import { HttpRecipeGateway } from '../infra/http-recipe.gateway';
import { AuthGateway } from '../../auth/domain/auth.gateway';
import { HttpAuthGateway } from '../../auth/infra/http-auth.gateway';
import { answerSession } from '../../auth/testing/auth-page.harness';
import { FavoritesGateway } from '../../favorites/domain/favorites.gateway';
import { HttpFavoritesGateway } from '../../favorites/infra/http-favorites.gateway';
import { answerAccountFavorites } from '../../favorites/testing/favorites-http';
import { LIST } from '../testing/write-failures';
import { browserStorageSnapshot } from '../testing/browser-storage';
import { storeActiveProfile, storedProfileId } from '../testing/profile-catalogue';
import { ALL_THREE_CRITERIA_URL, CRITERIA_CATALOGUE } from '../testing/catalog-criteria';
import { goBack } from '../testing/history';

const ROUTES: Routes = [
  { path: '', pathMatch: 'full', children: [] },
  { path: 'compte', children: [] },
  { path: 'reinitialiser-mot-de-passe', children: [] },
];

const TIME_CHOICES = ['Sans limite', '15 min', '30 min', '45 min', '60 min'];
const DIFFICULTY_CHOICES = ['Facile', 'Moyen', 'Difficile'];
const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const openFiltersAt = async (url: string) => {
  const { fixture } = await render(CatalogFilters, {
    providers: [
      provideRouter(ROUTES),
      provideLocationMocks(),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: RecipeGateway, useClass: HttpRecipeGateway },
      { provide: AuthGateway, useClass: HttpAuthGateway },
      { provide: FavoritesGateway, useClass: HttpFavoritesGateway },
    ],
  });
  const httpMock = TestBed.inject(HttpTestingController);
  const router = TestBed.inject(Router);
  const location = TestBed.inject(Location);
  if (!(location instanceof SpyLocation)) throw new Error('Location doublée attendue');
  const recipes = TestBed.inject(RecipeService);
  router.setUpLocationChangeListener();
  await answerSession(httpMock, null);
  TestBed.tick();
  for (const req of httpMock.match(LIST)) req.flush(CRITERIA_CATALOGUE);
  await answerAccountFavorites(httpMock);
  await router.navigateByUrl(url);
  await fixture.whenStable();

  const root = fixture.nativeElement as HTMLElement;
  const view = within(root);
  const settle = (): Promise<void> => fixture.whenStable();
  const filtersButton = (): HTMLElement => view.getByRole('button', { name: /^Filtres/ });
  const togglePanel = async (): Promise<void> => {
    await userEvent.click(filtersButton());
    await settle();
  };
  const choose = async (role: 'radio' | 'checkbox', name: string): Promise<string> => {
    await userEvent.click(view.getByRole(role, { name }));
    await settle();
    return router.url;
  };
  return {
    fixture,
    router,
    location,
    recipes,
    root,
    view,
    settle,
    filtersButton,
    togglePanel,
    choose,
  };
};

type Harness = Awaited<ReturnType<typeof openFiltersAt>>;

const panelOf = ({ filtersButton }: Harness): HTMLElement => {
  const id = filtersButton().getAttribute('aria-controls');
  const panel = id === null ? null : document.getElementById(id);
  if (panel === null) throw new Error('aucun panneau désigné par aria-controls');
  return panel;
};

const namesOf = (elements: readonly HTMLElement[]): string[] =>
  elements.map((element) =>
    element instanceof HTMLInputElement
      ? (element.labels?.[0]?.textContent.trim() ?? '')
      : element.textContent.trim(),
  );

const checkedIn = (group: HTMLElement, role: 'radio' | 'checkbox'): string[] =>
  namesOf(
    within(group)
      .getAllByRole(role)
      .filter((control) => control instanceof HTMLInputElement && control.checked),
  );

describe('CatalogFilters — bouton « Filtres »', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('se présente fermé, sans panneau désigné', async () => {
    const { filtersButton, view } = await openFiltersAt('/');

    const button = filtersButton();
    expect(button.getAttribute('type')).toBe('button');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.getAttribute('aria-controls')).toBeNull();
    expect(view.queryAllByRole('group')).toEqual([]);
  });

  it.each([
    { url: '/', name: 'Filtres' },
    { url: '/?temps=30', name: 'Filtres, 1 actif' },
    { url: '/?difficulte=facile,moyen', name: 'Filtres, 1 actif' },
    { url: '/?vegetarien=1', name: 'Filtres, 1 actif' },
    { url: '/?temps=30&difficulte=facile,moyen', name: 'Filtres, 2 actifs' },
    { url: ALL_THREE_CRITERIA_URL, name: 'Filtres, 3 actifs' },
    { url: '/?temps=25&difficulte=zz', name: 'Filtres' },
  ])('se nomme « $name » sur $url', async ({ url, name }) => {
    const { view } = await openFiltersAt(url);

    expect(view.queryAllByRole('button', { name })).toHaveLength(1);
    expect(view.queryAllByRole('button', { name: /^Filtres/ })).toHaveLength(1);
  });

  it('ouvre le panneau qu’il désigne en gardant le focus, puis le referme', async () => {
    const harness = await openFiltersAt('/');
    const { filtersButton, togglePanel, view } = harness;

    await togglePanel();
    const opened = filtersButton();
    const expandedWhenOpen = opened.getAttribute('aria-expanded');
    const panel = panelOf(harness);
    const focusedAtOpening = document.activeElement;
    await togglePanel();

    expect(expandedWhenOpen).toBe('true');
    expect(within(panel).getByRole('group', { name: 'Temps total maximal' })).toBeTruthy();
    expect(focusedAtOpening).toBe(opened);
    expect(filtersButton().getAttribute('aria-expanded')).toBe('false');
    expect(filtersButton().getAttribute('aria-controls')).toBeNull();
    expect(view.queryAllByRole('group')).toEqual([]);
  });

  it('compte les critères dans son nom au fil des choix', async () => {
    const { togglePanel, choose, view } = await openFiltersAt('/');
    await togglePanel();
    const readName = () =>
      ['Filtres', 'Filtres, 1 actif', 'Filtres, 2 actifs'].filter(
        (name) => view.queryAllByRole('button', { name }).length === 1,
      );

    const before = readName();
    await choose('radio', '30 min');
    const afterTime = readName();
    await choose('checkbox', 'Facile');
    const afterDifficulty = readName();
    await choose('checkbox', 'Moyen');

    expect([before, afterTime, afterDifficulty, readName()]).toEqual([
      ['Filtres'],
      ['Filtres, 1 actif'],
      ['Filtres, 2 actifs'],
      ['Filtres, 2 actifs'],
    ]);
  });
});

describe('CatalogFilters — panneau', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('nomme chaque contrôle et regroupe le temps et la difficulté', async () => {
    const harness = await openFiltersAt('/');
    await harness.togglePanel();
    const panel = within(panelOf(harness));

    const time = panel.getByRole('group', { name: 'Temps total maximal' });
    const difficulty = panel.getByRole('group', { name: 'Difficulté' });
    const radios = within(time).getAllByRole('radio');
    const groupNames = new Set(
      radios.map((radio) => (radio instanceof HTMLInputElement ? radio.name : '')),
    );

    expect(namesOf(radios)).toEqual(TIME_CHOICES);
    expect(groupNames.size).toBe(1);
    expect(groupNames.has('')).toBe(false);
    expect(namesOf(within(difficulty).getAllByRole('checkbox'))).toEqual(DIFFICULTY_CHOICES);
    expect(namesOf(panel.getAllByRole('checkbox'))).toEqual([
      ...DIFFICULTY_CHOICES,
      'Végétarien uniquement',
    ]);
    expect(namesOf(panel.getAllByRole('button'))).toEqual(['Réinitialiser']);
  });

  it.each([
    { url: '/', time: ['Sans limite'], difficulties: [], vegetarian: false },
    {
      url: ALL_THREE_CRITERIA_URL,
      time: ['30 min'],
      difficulties: ['Facile', 'Moyen'],
      vegetarian: true,
    },
    {
      url: '/?temps=60&difficulte=difficile',
      time: ['60 min'],
      difficulties: ['Difficile'],
      vegetarian: false,
    },
  ])('coche les critères lus dans $url', async ({ url, time, difficulties, vegetarian }) => {
    const harness = await openFiltersAt(url);
    await harness.togglePanel();
    const panel = within(panelOf(harness));
    const vegetarianOnly = panel.getByRole('checkbox', { name: 'Végétarien uniquement' });

    expect(checkedIn(panel.getByRole('group', { name: 'Temps total maximal' }), 'radio')).toEqual(
      time,
    );
    expect(checkedIn(panel.getByRole('group', { name: 'Difficulté' }), 'checkbox')).toEqual(
      difficulties,
    );
    expect(vegetarianOnly instanceof HTMLInputElement && vegetarianOnly.checked).toBe(vegetarian);
  });

  it('écrit chaque changement dans l’adresse du catalogue', async () => {
    const { togglePanel, choose } = await openFiltersAt('/');
    await togglePanel();

    const urls = [
      await choose('radio', '30 min'),
      await choose('checkbox', 'Facile'),
      await choose('checkbox', 'Moyen'),
      await choose('checkbox', 'Végétarien uniquement'),
      await choose('checkbox', 'Facile'),
      await choose('radio', 'Sans limite'),
      await choose('checkbox', 'Végétarien uniquement'),
    ];

    expect(urls).toEqual([
      '/?temps=30',
      '/?temps=30&difficulte=facile',
      '/?temps=30&difficulte=facile,moyen',
      '/?temps=30&difficulte=facile,moyen&vegetarien=1',
      '/?temps=30&difficulte=moyen&vegetarien=1',
      '/?difficulte=moyen&vegetarien=1',
      '/?difficulte=moyen',
    ]);
  });

  it('garde deux cases cochées sans attendre entre les clics', async () => {
    const { togglePanel, view, settle, router } = await openFiltersAt('/');
    await togglePanel();
    const facile = view.getByRole('checkbox', { name: 'Facile' });
    const moyen = view.getByRole('checkbox', { name: 'Moyen' });

    // Deux clics dans la même tâche : la première navigation n'est pas terminée au second.
    facile.click();
    moyen.click();
    await settle();

    expect(router.url).toBe('/?difficulte=facile,moyen');
  });

  it.each([
    {
      from: '/?vegetarien=1&token=jeton-7f3a9c&returnUrl=%2Fcompte',
      expected: '/?temps=30&vegetarien=1',
    },
    { from: '/reinitialiser-mot-de-passe?token=jeton-7f3a9c', expected: '/?temps=30' },
  ])('ne recopie aucun paramètre étranger depuis $from', async ({ from, expected }) => {
    const { togglePanel, choose } = await openFiltersAt(from);
    await togglePanel();

    expect(await choose('radio', '30 min')).toBe(expected);
  });

  it('ajoute une seule entrée d’historique depuis une autre page, que Retour referme', async () => {
    const { togglePanel, choose, location, router, settle } = await openFiltersAt('/compte');
    const start = location.urlChanges.length;
    await togglePanel();

    const urls = [await choose('radio', '30 min'), await choose('checkbox', 'Facile')];
    const changes = location.urlChanges.slice(start);
    await goBack(router, location);
    await settle();

    expect(urls).toEqual(['/?temps=30', '/?temps=30&difficulte=facile']);
    expect(changes).toEqual(['/?temps=30', 'replace: /?temps=30&difficulte=facile']);
    expect(router.url).toBe('/compte');
  });

  it('réinitialise les critères seuls : profil, onglet et recherche restent', async () => {
    storeActiveProfile('kids');
    const harness = await openFiltersAt('/?temps=15&difficulte=difficile&vegetarien=1');
    const { recipes } = harness;
    recipes.setActiveCategory('Végétarien');
    recipes.setSearchQuery('lentilles');
    await harness.togglePanel();

    await userEvent.click(within(panelOf(harness)).getByRole('button', { name: 'Réinitialiser' }));
    await harness.settle();

    expect(harness.router.url).toBe('/');
    expect(harness.view.queryAllByRole('button', { name: 'Filtres' })).toHaveLength(1);
    expect(recipes.activeCategory()).toBe('Végétarien');
    expect(recipes.searchQuery()).toBe('lentilles');
    expect(TestBed.inject(ProfileService).activeProfile().id).toBe('kids');
    expect(storedProfileId()).toBe('kids');
  });

  it('n’écrit aucun critère dans le stockage du navigateur', async () => {
    const { togglePanel, choose, router } = await openFiltersAt('/');
    await togglePanel();

    await choose('radio', '45 min');
    await choose('checkbox', 'Difficile');
    await choose('checkbox', 'Végétarien uniquement');

    expect(router.url).toBe('/?temps=45&difficulte=difficile&vegetarien=1');
    expect(browserStorageSnapshot()).not.toMatch(
      /temps|difficulte|vegetarien|maxTotalMinutes|difficulties|vegetarianOnly/,
    );
  });
});

describe('CatalogFilters — clavier', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('se parcourt à la tabulation depuis le bouton, dans l’ordre du panneau', async () => {
    const harness = await openFiltersAt('/');
    await harness.togglePanel();
    const panel = within(panelOf(harness));
    const expected = new Map<Element, string>([
      [panel.getByRole('radio', { name: 'Sans limite' }), 'Sans limite'],
      ...DIFFICULTY_CHOICES.map((name): [Element, string] => [
        panel.getByRole('checkbox', { name }),
        name,
      ]),
      [panel.getByRole('checkbox', { name: 'Végétarien uniquement' }), 'Végétarien uniquement'],
      [panel.getByRole('button', { name: 'Réinitialiser' }), 'Réinitialiser'],
    ]);

    harness.filtersButton().focus();
    const visited: string[] = [];
    for (let step = 0; step < expected.size; step += 1) {
      await userEvent.tab();
      visited.push(
        document.activeElement === null
          ? 'aucun'
          : (expected.get(document.activeElement) ?? document.activeElement.tagName),
      );
    }

    expect(visited).toEqual([...expected.values()]);
  });

  it('change le temps aux flèches et l’écrit dans l’adresse', async () => {
    const { togglePanel, view, settle, router } = await openFiltersAt('/');
    await togglePanel();
    view.getByRole('radio', { name: 'Sans limite' }).focus();

    await userEvent.keyboard('{ArrowDown}');
    await settle();

    expect(document.activeElement).toBe(view.getByRole('radio', { name: '15 min' }));
    expect(router.url).toBe('/?temps=15');
  });

  it('ferme le panneau à Échap et rend le focus au bouton « Filtres »', async () => {
    const harness = await openFiltersAt(ALL_THREE_CRITERIA_URL);
    await harness.togglePanel();
    harness.filtersButton().focus();
    await userEvent.tab();
    const focusedInPanel = panelOf(harness).contains(document.activeElement);

    await userEvent.keyboard('{Escape}');
    await harness.settle();

    expect(focusedInPanel).toBe(true);
    expect(harness.filtersButton().getAttribute('aria-expanded')).toBe('false');
    expect(harness.view.queryAllByRole('group')).toEqual([]);
    expect(document.activeElement).toBe(harness.filtersButton());
    expect(harness.router.url).toBe(ALL_THREE_CRITERIA_URL);
  });
});

describe('CatalogFilters — accessibilité', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it.each([
    { state: 'fermé', open: false },
    { state: 'ouvert', open: true },
  ])('ne présente aucune violation axe, panneau $state', async ({ open }) => {
    const harness = await openFiltersAt(ALL_THREE_CRITERIA_URL);
    if (open) await harness.togglePanel();

    const results = await axe.run(harness.root, {
      runOnly: { type: 'tag', values: WCAG_22_AA },
      // jsdom ne calcule pas le contraste : règle vérifiée au navigateur.
      rules: { 'color-contrast': { enabled: false } },
    });

    expect(harness.filtersButton().getAttribute('aria-expanded')).toBe(String(open));
    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});
