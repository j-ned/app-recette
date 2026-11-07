import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { render, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { RecipeDetailModalComponent } from './recipe-detail-modal';
import { RecipeService } from '../../core/services/recipe.service';
import { RecipeGateway } from '../../features/recipes/domain/gateways/recipe.gateway';
import { HttpRecipeGateway } from '../../features/recipes/infra/http-recipe.gateway';
import { AuthGateway } from '../../features/auth/domain/auth.gateway';
import { HttpAuthGateway } from '../../features/auth/infra/http-auth.gateway';
import { answerSession } from '../../features/auth/testing/auth-page.harness';
import { aSessionBody } from '../../features/auth/testing/session-body.builder';
import { aRecipe } from '../../features/recipes/testing/recipe.builder';
import { LIST } from '../../features/recipes/testing/write-failures';
import { FavoritesGateway } from '../../features/favorites/domain/favorites.gateway';
import { HttpFavoritesGateway } from '../../features/favorites/infra/http-favorites.gateway';
import { FavoritesStore } from '../../features/favorites/favorites.store';
import {
  answerAccountFavorites,
  favoriteButtonName,
  removeFavorite,
} from '../../features/favorites/testing/favorites-http';

const openDetailOf = async (canEdit: boolean, accountFavorites: readonly string[] = []) => {
  const recipe = aRecipe({ id: 'r-1', title: 'Gratin de la maison', canEdit });
  const { fixture } = await render(RecipeDetailModalComponent, {
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: RecipeGateway, useClass: HttpRecipeGateway },
      { provide: AuthGateway, useClass: HttpAuthGateway },
      { provide: FavoritesGateway, useClass: HttpFavoritesGateway },
    ],
  });
  const httpMock = TestBed.inject(HttpTestingController);
  await answerSession(httpMock, aSessionBody());
  TestBed.tick();
  httpMock.expectOne(LIST).flush([recipe]);
  await answerAccountFavorites(httpMock, accountFavorites);
  await fixture.whenStable();

  TestBed.inject(RecipeService).openRecipeDetail(recipe);
  await fixture.whenStable();
  const view = within(fixture.nativeElement as HTMLElement);
  expect(view.getByRole('heading', { name: 'Gratin de la maison' })).toBeTruthy();
  return { view, httpMock, fixture };
};

describe('RecipeDetailModalComponent — suppression réservée à l’auteur', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('ne propose pas de supprimer une recette que le lecteur ne peut pas modifier', async () => {
    const { view } = await openDetailOf(false);

    expect(view.queryByRole('button', { name: 'Supprimer cette recette' })).toBeNull();
  });

  it('propose de supprimer une recette que le lecteur peut modifier', async () => {
    const { view } = await openDetailOf(true);

    expect(view.getByRole('button', { name: 'Supprimer cette recette' })).toBeTruthy();
  });
});

describe('RecipeDetailModalComponent — bouton « Ma liste »', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('indique que la recette est dans les favoris du compte', async () => {
    const { view } = await openDetailOf(false, ['r-1']);

    const button = view.getByRole('button', { name: favoriteButtonName('Gratin de la maison') });
    expect(button.getAttribute('aria-pressed')).toBe('true');
  });

  it('retire la recette des favoris du compte, sous le même nom accessible', async () => {
    const { view, httpMock, fixture } = await openDetailOf(false, ['r-1']);

    await userEvent.click(
      view.getByRole('button', { name: favoriteButtonName('Gratin de la maison') }),
    );
    (await vi.waitFor(() => httpMock.expectOne(removeFavorite('r-1')))).flush(null, {
      status: 204,
      statusText: 'No Content',
    });
    await fixture.whenStable();

    const button = view.getByRole('button', { name: favoriteButtonName('Gratin de la maison') });
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(TestBed.inject(FavoritesStore).has('r-1')).toBe(false);
  });
});
