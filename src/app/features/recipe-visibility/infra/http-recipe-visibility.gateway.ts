import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { type Observable, map } from 'rxjs';
import { type Recipe, RecipeSchema } from '../../../core/models/recipe.model';
import type { VisibleTo } from '../../../core/models/recipe-visibility.model';
import { RecipeVisibilityGateway } from '../domain/recipe-visibility.gateway';

@Injectable()
export class HttpRecipeVisibilityGateway implements RecipeVisibilityGateway {
  private readonly http = inject(HttpClient);

  change(recipeId: string, target: VisibleTo): Observable<Recipe> {
    return this.http
      .put<unknown>(`/api/recipes/${encodeURIComponent(recipeId)}/visibility`, target)
      .pipe(map((body) => RecipeSchema.parse(body)));
  }

  copyToGroup(recipeId: string, groupId: string): Observable<Recipe> {
    return this.http
      .post<unknown>(`/api/recipes/${encodeURIComponent(recipeId)}/copies`, { groupId })
      .pipe(map((body) => RecipeSchema.parse(body)));
  }
}
