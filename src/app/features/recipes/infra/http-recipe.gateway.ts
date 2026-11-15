import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { RecipeGateway } from '../domain/gateways/recipe.gateway';
import { CreateRecipeInput, NewRecipeRequest, Recipe } from '../domain/models/recipe.model';
import { CreateRecipeSchema, RecipeSchema } from '../../../core/models/recipe.model';

@Injectable({
  providedIn: 'root',
})
export class HttpRecipeGateway implements RecipeGateway {
  private readonly http = inject(HttpClient);

  getAll(): Observable<Recipe[]> {
    return this.http
      .get<unknown>('/api/recipes')
      .pipe(map((body) => RecipeSchema.array().parse(body)));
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
      .pipe(map((body) => CreateRecipeSchema.parse(body)));
  }
}
