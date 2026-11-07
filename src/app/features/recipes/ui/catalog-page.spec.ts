import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { render, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import CatalogPage from './catalog-page';
import { RecipeService } from '../../../core/services/recipe.service';
import { INITIAL_RECIPES } from '../../../core/data/initial-recipes';
import { RecipeGateway } from '../domain/gateways/recipe.gateway';
import { HttpRecipeGateway } from '../infra/http-recipe.gateway';
import { AuthGateway } from '../../auth/domain/auth.gateway';
import { HttpAuthGateway } from '../../auth/infra/http-auth.gateway';
import { type Reply, answerSession, networkFailure } from '../../auth/testing/auth-page.harness';
import { aRecipe } from '../testing/recipe.builder';
import { LEGACY_CUSTOM_RECIPES_KEY } from '../testing/browser-storage';
import { LIST, WRITE_FAILURES, type WriteFailure } from '../testing/write-failures';

const SERVED = [aRecipe({ id: 'r-1', title: 'Risotto aux cèpes du serveur' })];

const flushList =
  (body: object): Reply =>
  (req) => {
    req.flush(body);
  };

const openCatalog = async (firstAnswer: Reply) => {
  const { fixture } = await render(CatalogPage, {
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: RecipeGateway, useClass: HttpRecipeGateway },
      { provide: AuthGateway, useClass: HttpAuthGateway },
    ],
  });
  const httpMock = TestBed.inject(HttpTestingController);
  const answerList = async (reply: Reply) => {
    TestBed.tick();
    reply(httpMock.expectOne(LIST));
    await fixture.whenStable();
  };
  await answerSession(httpMock, null);
  await answerList(firstAnswer);
  const root = fixture.nativeElement as HTMLElement;
  const shownTitles = (titles: readonly string[]) =>
    titles.filter((title) => within(root).queryAllByText(title).length > 0);
  return { view: within(root), answerList, shownTitles, fixture };
};

const DEMO_TITLES = INITIAL_RECIPES.map((recipe) => recipe.title);

describe('CatalogPage — catalogue indisponible', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(
      LEGACY_CUSTOM_RECIPES_KEY,
      JSON.stringify([aRecipe({ id: 'recette-locale', title: 'Recette restée en local' })]),
    );
  });

  afterEach(() => {
    localStorage.clear();
  });

  it.each(WRITE_FAILURES.filter(({ status }) => status === 0 || status >= 500))(
    'affiche l’état d’erreur sans catalogue de démonstration après $label',
    async ({ reply }: WriteFailure) => {
      const { view, shownTitles } = await openCatalog(reply);

      expect(view.getByRole('heading', { level: 1, name: 'Catalogue indisponible' })).toBeTruthy();
      expect(
        view.getByText(
          'Les recettes n’ont pas pu être chargées. Réessayez dans quelques instants.',
        ),
      ).toBeTruthy();
      expect(shownTitles(DEMO_TITLES)).toEqual([]);
      expect(view.queryAllByText('Recette restée en local')).toEqual([]);
    },
  );

  it('affiche l’état d’erreur, sans données partielles, pour une réponse non conforme', async () => {
    const { view } = await openCatalog(
      flushList([...SERVED, { id: 'r-2', title: 'Recette tronquée' }]),
    );

    expect(view.getByRole('heading', { level: 1, name: 'Catalogue indisponible' })).toBeTruthy();
    expect(view.queryAllByText('Risotto aux cèpes du serveur')).toEqual([]);
    expect(view.queryAllByText('Recette tronquée')).toEqual([]);
  });

  it('recharge le catalogue quand le visiteur clique « Réessayer »', async () => {
    const { view, answerList } = await openCatalog(networkFailure);

    await userEvent.click(view.getByRole('button', { name: 'Réessayer' }));
    await answerList(flushList(SERVED));

    expect(
      view.getByRole('heading', { level: 1, name: 'Risotto aux cèpes du serveur' }),
    ).toBeTruthy();
    expect(view.queryByRole('heading', { name: 'Catalogue indisponible' })).toBeNull();
  });

  it('garde le focus sur « Réessayer », occupé et sans double requête, pendant le rechargement', async () => {
    const { view, answerList } = await openCatalog(networkFailure);
    const retry = view.getByRole('button', { name: 'Réessayer' });

    await userEvent.click(retry);
    await userEvent.click(retry);
    TestBed.tick();

    expect(view.queryByRole('button', { name: 'Réessayer' })).toBe(retry);
    expect(retry.getAttribute('aria-busy')).toBe('true');
    expect(document.activeElement).toBe(retry);
    await answerList(flushList(SERVED));
  });

  it('affiche le catalogue quand le rechargement réussit après « Réessayer »', async () => {
    const { view, answerList } = await openCatalog(networkFailure);
    const retry = view.getByRole('button', { name: 'Réessayer' });

    await userEvent.click(retry);
    TestBed.tick();
    const busyRetry = view.queryByRole('button', { name: 'Réessayer' });
    await answerList(flushList(SERVED));

    expect(busyRetry).toBe(retry);
    expect(
      view.getByRole('heading', { level: 1, name: 'Risotto aux cèpes du serveur' }),
    ).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Réessayer' })).toBeNull();
  });

  it('reste sur l’état d’erreur avec le focus sur « Réessayer » quand le rechargement échoue', async () => {
    const { view, answerList } = await openCatalog(networkFailure);
    const retry = view.getByRole('button', { name: 'Réessayer' });

    await userEvent.click(retry);
    await answerList(networkFailure);

    const after = view.getByRole('button', { name: 'Réessayer' });
    expect(view.getByRole('heading', { level: 1, name: 'Catalogue indisponible' })).toBeTruthy();
    expect(document.activeElement).toBe(after);
    expect(after.getAttribute('aria-busy')).not.toBe('true');
    expect(after.hasAttribute('disabled')).toBe(false);
  });
});

describe('CatalogPage — recherche sans résultat', () => {
  it('propose d’enregistrer une recette par un lien vers la fenêtre d’ajout', async () => {
    const { view, fixture } = await openCatalog(flushList(SERVED));

    TestBed.inject(RecipeService).setSearchQuery('introuvable');
    await fixture.whenStable();

    const link = view.getByRole('link', { name: '+ Enregistrer cette recette' });
    expect(link.getAttribute('href')).toBe('/recettes/nouvelle');
  });
});
