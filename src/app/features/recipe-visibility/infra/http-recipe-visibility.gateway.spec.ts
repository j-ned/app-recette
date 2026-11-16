import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import { ZodError } from 'zod';
import {
  FAMILLE_MARTIN,
  aGroupRecipe,
  aPrivateRecipe,
  aRecipe,
} from '../../recipes/testing/recipe.builder';
import {
  copyRequest,
  recipeNotPrivate,
  recipeNotPublic,
  visibilityChange,
} from '../testing/visibility-http';
import { HttpRecipeVisibilityGateway } from './http-recipe-visibility.gateway';

describe('HttpRecipeVisibilityGateway', () => {
  let gateway: HttpRecipeVisibilityGateway;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), HttpRecipeVisibilityGateway],
    });
    gateway = TestBed.inject(HttpRecipeVisibilityGateway);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('rend une recette publique en PUT et rend la recette servie', async () => {
    const served = aRecipe({ id: 'r-1' });
    const changed = firstValueFrom(gateway.change('r-1', { kind: 'public' }));

    const req = httpMock.expectOne(visibilityChange('r-1'));
    req.flush(served);

    expect(req.request.body).toEqual({ kind: 'public' });
    await expect(changed).resolves.toEqual(served);
  });

  it('réserve une recette à un groupe et rend la recette servie', async () => {
    const served = aGroupRecipe(FAMILLE_MARTIN, { id: 'r-1' });
    const changed = firstValueFrom(
      gateway.change('r-1', { kind: 'group', groupId: FAMILLE_MARTIN.id }),
    );

    const req = httpMock.expectOne(visibilityChange('r-1'));
    req.flush(served);

    expect(req.request.body).toEqual({ kind: 'group', groupId: FAMILLE_MARTIN.id });
    await expect(changed).resolves.toEqual(served);
  });

  it('encode l’identifiant de la recette dans l’adresse', async () => {
    const changed = firstValueFrom(gateway.change('a/b?c', { kind: 'public' }));

    httpMock
      .expectOne({ method: 'PUT', url: '/api/recipes/a%2Fb%3Fc/visibility' })
      .flush(aRecipe({ id: 'a/b?c' }));

    await expect(changed).resolves.toEqual(aRecipe({ id: 'a/b?c' }));
  });

  it('rejette une réponse hors schéma', async () => {
    const changed = firstValueFrom(gateway.change('r-1', { kind: 'public' }));

    httpMock
      .expectOne(visibilityChange('r-1'))
      .flush({ ...aPrivateRecipe({ id: 'r-1' }), visibility: { kind: 'tous' } });

    await expect(changed).rejects.toBeInstanceOf(ZodError);
  });

  it('transmet un refus du serveur tel quel', async () => {
    const changed = firstValueFrom(
      gateway.change('r-1', { kind: 'group', groupId: FAMILLE_MARTIN.id }),
    );

    recipeNotPrivate(httpMock.expectOne(visibilityChange('r-1')));

    await expect(changed).rejects.toBeInstanceOf(HttpErrorResponse);
    await expect(changed).rejects.toMatchObject({ status: 409 });
  });

  it('copie une recette dans un groupe en POST et rend la copie servie', async () => {
    const copy = aGroupRecipe(FAMILLE_MARTIN, { id: 'r-copie' });
    const copied = firstValueFrom(gateway.copyToGroup('r-1', FAMILLE_MARTIN.id));

    const req = httpMock.expectOne(copyRequest('r-1'));
    req.flush(copy, { status: 201, statusText: 'Created' });

    expect(req.request.body).toEqual({ groupId: FAMILLE_MARTIN.id });
    await expect(copied).resolves.toEqual(copy);
  });

  it('encode l’identifiant de la recette copiée dans l’adresse', async () => {
    const copy = aGroupRecipe(FAMILLE_MARTIN, { id: 'r-copie' });
    const copied = firstValueFrom(gateway.copyToGroup('a/b?c', FAMILLE_MARTIN.id));

    httpMock
      .expectOne({ method: 'POST', url: '/api/recipes/a%2Fb%3Fc/copies' })
      .flush(copy, { status: 201, statusText: 'Created' });

    await expect(copied).resolves.toEqual(copy);
  });

  it('rejette une copie servie hors schéma', async () => {
    const copied = firstValueFrom(gateway.copyToGroup('r-1', FAMILLE_MARTIN.id));

    httpMock
      .expectOne(copyRequest('r-1'))
      .flush(
        { ...aGroupRecipe(FAMILLE_MARTIN, { id: 'r-copie' }), visibility: { kind: 'tous' } },
        { status: 201, statusText: 'Created' },
      );

    await expect(copied).rejects.toBeInstanceOf(ZodError);
  });

  it('transmet un refus de copie tel quel', async () => {
    const copied = firstValueFrom(gateway.copyToGroup('r-1', FAMILLE_MARTIN.id));

    recipeNotPublic(httpMock.expectOne(copyRequest('r-1')));

    await expect(copied).rejects.toBeInstanceOf(HttpErrorResponse);
    await expect(copied).rejects.toMatchObject({ status: 409 });
  });
});
