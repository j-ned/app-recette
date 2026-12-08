import { TestBed } from '@angular/core/testing';
import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import { ZodError } from 'zod';
import { HttpRecipeGateway } from './http-recipe.gateway';
import {
  aCreateRecipeInput,
  aNewRecipeRequest,
  aRatedRecipe,
  aRecipe,
} from '../testing/recipe.builder';
import { LEGACY_CUSTOM_RECIPES_KEY, browserStorageSnapshot } from '../testing/browser-storage';
import {
  CREATE,
  IMPORT,
  LIST,
  WRITE_FAILURES,
  type WriteFailure,
  deletion,
} from '../testing/write-failures';

const MARMITON_POIREAUX =
  'https://www.marmiton.org/recettes/recette_tarte-aux-poireaux-et-aux-lardons_12850.aspx';

describe('HttpRecipeGateway', () => {
  let gateway: HttpRecipeGateway;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem(
      LEGACY_CUSTOM_RECIPES_KEY,
      JSON.stringify([aRecipe({ id: 'recette-locale', title: 'Recette restée en local' })]),
    );
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), HttpRecipeGateway],
    });
    gateway = TestBed.inject(HttpRecipeGateway);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  const watchStorage = () => ({
    getItem: vi.spyOn(Storage.prototype, 'getItem'),
    setItem: vi.spyOn(Storage.prototype, 'setItem'),
    removeItem: vi.spyOn(Storage.prototype, 'removeItem'),
  });

  describe('lecture du catalogue', () => {
    it('renvoie les recettes du serveur validées, sans champ inconnu', async () => {
      const served = [aRecipe({ id: 'r-1' }), aRecipe({ id: 'r-2', canEdit: false })];
      const result = firstValueFrom(gateway.getAll());

      httpMock.expectOne(LIST).flush(served.map((recipe) => ({ ...recipe, ownerId: 'user-ana' })));

      await expect(result).resolves.toEqual(served);
    });

    it('suit X-Next-Cursor jusqu’à la dernière page et rend le catalogue entier, dans l’ordre', async () => {
      const [first, second, third] = [
        aRecipe({ id: 'r-1' }),
        aRecipe({ id: 'r-2' }),
        aRecipe({ id: 'r-3' }),
      ];
      const result = firstValueFrom(gateway.getAll());

      httpMock.expectOne(LIST).flush([first], { headers: { 'X-Next-Cursor': 'page-2' } });
      httpMock
        .expectOne({ method: 'GET', url: '/api/recipes?cursor=page-2' })
        .flush([second], { headers: { 'X-Next-Cursor': 'page 3&x' } });
      httpMock.expectOne({ method: 'GET', url: '/api/recipes?cursor=page%203%26x' }).flush([third]);

      await expect(result).resolves.toEqual([first, second, third]);
    });

    it('échoue sans catalogue partiel quand une page suivante est en panne', async () => {
      const result = firstValueFrom(gateway.getAll());

      httpMock
        .expectOne(LIST)
        .flush([aRecipe({ id: 'r-1' })], { headers: { 'X-Next-Cursor': 'page-2' } });
      httpMock
        .expectOne({ method: 'GET', url: '/api/recipes?cursor=page-2' })
        .flush(null, { status: 500, statusText: 'Erreur' });

      await expect(result).rejects.toMatchObject({ status: 500 });
    });

    it('rejette un catalogue dont une recette ne respecte pas le schéma', async () => {
      const result = firstValueFrom(gateway.getAll());

      httpMock.expectOne(LIST).flush([aRecipe({ id: 'r-1' }), { id: 'r-2', title: 'Incomplète' }]);

      await expect(result).rejects.toBeInstanceOf(ZodError);
    });

    it('renvoie le score servi de chaque recette, tel quel', async () => {
      const served = [aRatedRecipe(80, 5, { id: 'r-1' }), aRecipe({ id: 'r-2' })];
      const result = firstValueFrom(gateway.getAll());

      httpMock.expectOne(LIST).flush(served);

      await expect(result).resolves.toEqual(served);
    });

    it.each([
      ['sans score', undefined],
      ['avec un pourcentage sous 5 votes', { kind: 'rated', percent: 80, votes: 4 }],
      ['avec un pourcentage sans sorte de score', { percent: 98 }],
    ])('rejette un catalogue dont une recette est servie %s', async (_case, rating) => {
      const result = firstValueFrom(gateway.getAll());

      httpMock
        .expectOne(LIST)
        .flush([aRecipe({ id: 'r-1' }), { ...aRecipe({ id: 'r-2' }), rating }]);

      await expect(result).rejects.toBeInstanceOf(ZodError);
    });

    it.each(WRITE_FAILURES.filter(({ status }) => status === 500 || status === 0))(
      'propage l’échec ($label) sans lire ni substituer de catalogue local',
      async ({ reply, status }: WriteFailure) => {
        const storage = watchStorage();
        const before = browserStorageSnapshot();
        const result = firstValueFrom(gateway.getAll());

        reply(httpMock.expectOne(LIST));

        await expect(result).rejects.toBeInstanceOf(HttpErrorResponse);
        await expect(result).rejects.toMatchObject({ status });
        expect(storage.getItem).not.toHaveBeenCalled();
        expect(browserStorageSnapshot()).toBe(before);
      },
    );

    it('propage l’échec de lecture d’une recette sans repli local', async () => {
      const storage = watchStorage();
      const result = firstValueFrom(gateway.getById('recette-locale'));

      httpMock
        .expectOne({ method: 'GET', url: '/api/recipes/recette-locale' })
        .flush(null, { status: 500, statusText: 'Erreur' });

      await expect(result).rejects.toMatchObject({ status: 500 });
      expect(storage.getItem).not.toHaveBeenCalled();
    });

    it('renvoie une recette du serveur validée', async () => {
      const served = aRecipe({ id: 'r-9' });
      const result = firstValueFrom(gateway.getById('r-9'));

      httpMock
        .expectOne({ method: 'GET', url: '/api/recipes/r-9' })
        .flush({ ...served, ownerId: 'user-ana' });

      await expect(result).resolves.toEqual(served);
    });
  });

  describe('création', () => {
    it('envoie la saisie et renvoie la recette créée par le serveur', async () => {
      const input = aNewRecipeRequest({ title: 'Crêpes bretonnes' });
      const saved = aRecipe({ id: 'r-serveur', title: 'Crêpes bretonnes' });
      const result = firstValueFrom(gateway.create(input));

      const req = httpMock.expectOne(CREATE);
      expect(req.request.body).toEqual(input);
      req.flush(saved, { status: 201, statusText: 'Created' });

      await expect(result).resolves.toEqual(saved);
    });

    it.each(WRITE_FAILURES)(
      'propage le refus ($label) sans rien écrire dans le stockage du navigateur',
      async ({ reply, status }: WriteFailure) => {
        const storage = watchStorage();
        const before = browserStorageSnapshot();
        const result = firstValueFrom(gateway.create(aNewRecipeRequest()));

        reply(httpMock.expectOne(CREATE));

        await expect(result).rejects.toMatchObject({ status });
        expect(storage.setItem).not.toHaveBeenCalled();
        expect(storage.removeItem).not.toHaveBeenCalled();
        expect(browserStorageSnapshot()).toBe(before);
      },
    );
  });

  describe('suppression', () => {
    it('supprime la recette côté serveur', async () => {
      const result = firstValueFrom(gateway.delete('r-1'), { defaultValue: 'aucune valeur' });

      httpMock.expectOne(deletion('r-1')).flush({ id: 'r-1' });

      await expect(result).resolves.toBeUndefined();
    });

    it.each(WRITE_FAILURES)(
      'propage le refus ($label) sans rien écrire dans le stockage du navigateur',
      async ({ reply, status }: WriteFailure) => {
        const storage = watchStorage();
        const before = browserStorageSnapshot();
        const result = firstValueFrom(gateway.delete('recette-locale'));

        reply(httpMock.expectOne(deletion('recette-locale')));

        await expect(result).rejects.toMatchObject({ status });
        expect(storage.setItem).not.toHaveBeenCalled();
        expect(storage.removeItem).not.toHaveBeenCalled();
        expect(browserStorageSnapshot()).toBe(before);
      },
    );
  });

  describe('import depuis un lien', () => {
    it('envoie le lien et renvoie la saisie extraite, validée', async () => {
      const extracted = aCreateRecipeInput({ title: 'Tarte aux poireaux' });
      const result = firstValueFrom(gateway.importFromUrl(MARMITON_POIREAUX));

      const req = httpMock.expectOne(IMPORT);
      expect(req.request.body).toEqual({ url: MARMITON_POIREAUX });
      req.flush({ ...extracted, ownerId: 'user-ana', matchPercentage: 87 });

      await expect(result).resolves.toEqual(extracted);
    });

    it('rejette une extraction qui ne respecte pas le schéma', async () => {
      const result = firstValueFrom(gateway.importFromUrl(MARMITON_POIREAUX));

      httpMock.expectOne(IMPORT).flush({ title: 'Sans ingrédients' });

      await expect(result).rejects.toBeInstanceOf(ZodError);
    });

    it.each(WRITE_FAILURES)(
      'propage le refus ($label) sans substituer l’échantillon Marmiton',
      async ({ reply, status }: WriteFailure) => {
        const result = firstValueFrom(gateway.importFromUrl(MARMITON_POIREAUX));

        reply(httpMock.expectOne(IMPORT));

        await expect(result).rejects.toBeInstanceOf(HttpErrorResponse);
        await expect(result).rejects.toMatchObject({ status });
      },
    );

    it('propage une extraction refusée par le serveur avec son détail', async () => {
      const result = firstValueFrom(gateway.importFromUrl('https://exemple.test/recette'));

      httpMock.expectOne(IMPORT).flush(
        {
          type: 'about:blank',
          title: 'Import impossible',
          status: 422,
          detail: 'Aucune recette trouvée sur cette page.',
        },
        { status: 422, statusText: 'Unprocessable' },
      );

      await expect(result).rejects.toMatchObject({
        status: 422,
        error: { detail: 'Aucune recette trouvée sur cette page.' },
      });
    });
  });
});
