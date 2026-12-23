import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { EMPTY, Observable, expand, map, reduce } from 'rxjs';
import { RecipeGateway } from '../domain/gateways/recipe.gateway';
import { CreateRecipeInput, NewRecipeRequest, Recipe } from '../domain/models/recipe.model';
import { ImportedRecipeSchema, RecipeSchema } from '../../../core/models/recipe.model';

interface CataloguePage {
  readonly recipes: Recipe[];
  readonly next: string | null;
}

@Injectable({
  providedIn: 'root',
})
export class HttpRecipeGateway implements RecipeGateway {
  private readonly http = inject(HttpClient);

  /** Le serveur borne chaque réponse : le catalogue entier se lit en suivant `X-Next-Cursor`. */
  getAll(): Observable<Recipe[]> {
    return this.cataloguePage(null).pipe(
      expand(({ next }) => (next === null ? EMPTY : this.cataloguePage(next))),
      reduce<CataloguePage, Recipe[]>((all, { recipes }) => [...all, ...recipes], []),
    );
  }

  private cataloguePage(cursor: string | null): Observable<CataloguePage> {
    return this.http
      .get<unknown>('/api/recipes', {
        observe: 'response',
        ...(cursor === null ? {} : { params: { cursor } }),
      })
      .pipe(
        map((response) => ({
          recipes: RecipeSchema.array().parse(response.body),
          next: response.headers.get('X-Next-Cursor'),
        })),
      );
  }

  getById(id: string): Observable<Recipe> {
    return this.http
      .get<unknown>(`/api/recipes/${id}`)
      .pipe(map((body) => RecipeSchema.parse(body)));
  }

  create(request: NewRecipeRequest): Observable<Recipe> {
    return this.http
      .post<unknown>('/api/recipes', request)
      .pipe(map((body) => RecipeSchema.parse(body)));
  }

  delete(id: string): Observable<void> {
    return this.http.delete<unknown>(`/api/recipes/${id}`).pipe(map(() => undefined));
  }

  importFromUrl(url: string): Observable<CreateRecipeInput> {
    return this.http
      .post<unknown>('/api/recipes/import-url', { url })
      .pipe(map((body) => ImportedRecipeSchema.parse(body)));
  }
}
