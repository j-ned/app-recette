import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import { ZodError } from 'zod';
import { HttpFavoritesGateway } from './http-favorites.gateway';
import {
  ACCOUNT_FAVORITES,
  MERGE_FAVORITES,
  addFavorite,
  removeFavorite,
} from '../testing/favorites-http';

describe('HttpFavoritesGateway', () => {
  let gateway: HttpFavoritesGateway;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), HttpFavoritesGateway],
    });
    gateway = TestBed.inject(HttpFavoritesGateway);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('renvoie les favoris du compte servis par le serveur', async () => {
    const listed = firstValueFrom(gateway.list());

    httpMock.expectOne(ACCOUNT_FAVORITES).flush({ recipeIds: ['tatin', 'curry'] });

    await expect(listed).resolves.toEqual(['tatin', 'curry']);
  });

  it('rejette une liste de favoris qui ne respecte pas le schéma', async () => {
    const listed = firstValueFrom(gateway.list());

    httpMock.expectOne(ACCOUNT_FAVORITES).flush({ recipeIds: ['tatin', 42] });

    await expect(listed).rejects.toBeInstanceOf(ZodError);
  });

  it('ajoute une recette aux favoris du compte', async () => {
    const added = firstValueFrom(gateway.add('tatin'), { defaultValue: undefined });

    httpMock.expectOne(addFavorite('tatin')).flush(null, { status: 204, statusText: 'No Content' });

    await expect(added).resolves.toBeUndefined();
  });

  it('retire une recette des favoris du compte', async () => {
    const removed = firstValueFrom(gateway.remove('tatin'), { defaultValue: undefined });

    httpMock
      .expectOne(removeFavorite('tatin'))
      .flush(null, { status: 204, statusText: 'No Content' });

    await expect(removed).resolves.toBeUndefined();
  });

  it('encode l’identifiant de la recette dans l’adresse', async () => {
    const added = firstValueFrom(gateway.add('../recipes/r 1'), { defaultValue: undefined });

    httpMock
      .expectOne(addFavorite('..%2Frecipes%2Fr%201'))
      .flush(null, { status: 204, statusText: 'No Content' });

    await expect(added).resolves.toBeUndefined();
  });

  it('envoie les favoris de l’appareil et renvoie l’union servie par le serveur', async () => {
    const merged = firstValueFrom(gateway.merge(['tatin', 'curry']));

    const req = httpMock.expectOne(MERGE_FAVORITES);
    req.flush({ recipeIds: ['curry', 'risotto', 'tatin'] });

    expect(req.request.body).toEqual({ recipeIds: ['tatin', 'curry'] });
    await expect(merged).resolves.toEqual(['curry', 'risotto', 'tatin']);
  });

  it('rejette une union qui ne respecte pas le schéma', async () => {
    const merged = firstValueFrom(gateway.merge(['tatin']));

    httpMock.expectOne(MERGE_FAVORITES).flush({ ids: ['tatin'] });

    await expect(merged).rejects.toBeInstanceOf(ZodError);
  });
});
