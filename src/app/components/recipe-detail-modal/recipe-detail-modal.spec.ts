import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { render, within } from '@testing-library/angular';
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

const openDetailOf = async (canEdit: boolean) => {
  const recipe = aRecipe({ id: 'r-1', title: 'Gratin de la maison', canEdit });
  const { fixture } = await render(RecipeDetailModalComponent, {
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: RecipeGateway, useClass: HttpRecipeGateway },
      { provide: AuthGateway, useClass: HttpAuthGateway },
    ],
  });
  const httpMock = TestBed.inject(HttpTestingController);
  await answerSession(httpMock, aSessionBody());
  TestBed.tick();
  httpMock.expectOne(LIST).flush([recipe]);
  await fixture.whenStable();

  TestBed.inject(RecipeService).openRecipeDetail(recipe);
  await fixture.whenStable();
  const view = within(fixture.nativeElement as HTMLElement);
  expect(view.getByRole('heading', { name: 'Gratin de la maison' })).toBeTruthy();
  return view;
};

describe('RecipeDetailModalComponent — suppression réservée à l’auteur', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('ne propose pas de supprimer une recette que le lecteur ne peut pas modifier', async () => {
    const view = await openDetailOf(false);

    expect(view.queryByRole('button', { name: 'Supprimer cette recette' })).toBeNull();
  });

  it('propose de supprimer une recette que le lecteur peut modifier', async () => {
    const view = await openDetailOf(true);

    expect(view.getByRole('button', { name: 'Supprimer cette recette' })).toBeTruthy();
  });
});
