import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import { ZodError } from 'zod';
import { HttpModerationGateway } from './http-moderation.gateway';
import { aRecipe } from '../../recipes/testing/recipe.builder';
import { aComment } from '../../recipe-feedback/testing/feedback-http';
import {
  adminDeleteComment,
  adminDeleteRecipe,
  hideComment,
  hideRecipe,
  restoreComment,
  restoreRecipe,
} from '../testing/moderation-http';

const HIDDEN_AT = '2026-11-13T09:30:00.000Z';

describe('HttpModerationGateway', () => {
  let gateway: HttpModerationGateway;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), HttpModerationGateway],
    });
    gateway = TestBed.inject(HttpModerationGateway);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('masque une recette en PUT et rend la recette servie', async () => {
    const served = aRecipe({ id: 'r-1', canEdit: false, hiddenAt: HIDDEN_AT });
    const hidden = firstValueFrom(gateway.hideRecipe('r-1'));

    httpMock.expectOne(hideRecipe('r-1')).flush(served);

    await expect(hidden).resolves.toEqual(served);
  });

  it('rétablit une recette en DELETE sur sa marque de masquage et rend la recette servie', async () => {
    const served = aRecipe({ id: 'r-1', canEdit: false, hiddenAt: null });
    const restored = firstValueFrom(gateway.restoreRecipe('r-1'));

    const req = httpMock.expectOne(restoreRecipe('r-1'));
    req.flush(served);

    expect(req.request.body).toBeNull();
    await expect(restored).resolves.toEqual(served);
  });

  it('supprime une recette par la route d’administration', async () => {
    const done = firstValueFrom(gateway.deleteRecipe('r-1'), { defaultValue: 'aucune valeur' });

    httpMock
      .expectOne(adminDeleteRecipe('r-1'))
      .flush(null, { status: 204, statusText: 'No Content' });

    await expect(done).resolves.toBeUndefined();
  });

  it('masque un commentaire en PUT et rend le commentaire servi', async () => {
    const served = aComment({ id: 'c-bob', hiddenAt: HIDDEN_AT });
    const hidden = firstValueFrom(gateway.hideComment('c-bob'));

    httpMock.expectOne(hideComment('c-bob')).flush(served);

    await expect(hidden).resolves.toEqual(served);
  });

  it('rétablit un commentaire en DELETE sur sa marque de masquage et rend le commentaire servi', async () => {
    const served = aComment({ id: 'c-bob', hiddenAt: null });
    const restored = firstValueFrom(gateway.restoreComment('c-bob'));

    httpMock.expectOne(restoreComment('c-bob')).flush(served);

    await expect(restored).resolves.toEqual(served);
  });

  it('supprime un commentaire par la route d’administration', async () => {
    const done = firstValueFrom(gateway.deleteComment('c-bob'), { defaultValue: 'aucune valeur' });

    httpMock
      .expectOne(adminDeleteComment('c-bob'))
      .flush(null, { status: 204, statusText: 'No Content' });

    await expect(done).resolves.toBeUndefined();
  });

  it('encode l’identifiant d’une recette dans le chemin', async () => {
    const served = aRecipe({ id: 'a/b é', canEdit: false, hiddenAt: HIDDEN_AT });
    const hidden = firstValueFrom(gateway.hideRecipe('a/b é'));

    const req = httpMock.expectOne(hideRecipe('a/b é'));
    req.flush(served);

    expect(req.request.url).toBe('/api/admin/recipes/a%2Fb%20%C3%A9/hidden');
    await expect(hidden).resolves.toEqual(served);
  });

  it('encode l’identifiant d’un commentaire dans le chemin', async () => {
    const done = firstValueFrom(gateway.deleteComment('a/b é'), { defaultValue: 'aucune valeur' });

    const req = httpMock.expectOne(adminDeleteComment('a/b é'));
    req.flush(null, { status: 204, statusText: 'No Content' });

    expect(req.request.url).toBe('/api/admin/comments/a%2Fb%20%C3%A9');
    await expect(done).resolves.toBeUndefined();
  });

  it('rejette une recette servie sans indication de masquage', async () => {
    const result = firstValueFrom(gateway.restoreRecipe('r-1'));

    httpMock
      .expectOne(restoreRecipe('r-1'))
      .flush({ ...aRecipe({ id: 'r-1' }), hiddenAt: undefined });

    await expect(result).rejects.toBeInstanceOf(ZodError);
  });

  it('rejette un commentaire servi avec une date de masquage invalide', async () => {
    const result = firstValueFrom(gateway.hideComment('c-bob'));

    httpMock
      .expectOne(hideComment('c-bob'))
      .flush({ ...aComment({ id: 'c-bob' }), hiddenAt: 'hier' });

    await expect(result).rejects.toBeInstanceOf(ZodError);
  });

  it('propage le refus du serveur', async () => {
    const result = firstValueFrom(gateway.restoreComment('c-bob'));

    httpMock
      .expectOne(restoreComment('c-bob'))
      .flush(
        { title: 'Ressource introuvable', status: 404 },
        { status: 404, statusText: 'Introuvable' },
      );

    await expect(result).rejects.toMatchObject({ status: 404 });
    await expect(result).rejects.toBeInstanceOf(HttpErrorResponse);
  });
});
