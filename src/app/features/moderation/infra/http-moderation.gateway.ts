import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { type Observable, map } from 'rxjs';
import {
  type HiddenContentPage,
  HiddenContentPageSchema,
} from '../../../core/models/moderation.model';
import { type Recipe, RecipeSchema } from '../../../core/models/recipe.model';
import { type RecipeComment, RecipeCommentSchema } from '../../../core/models/recipe-comment.model';
import { ModerationGateway } from '../domain/moderation.gateway';

const recipePath = (recipeId: string) => `/api/admin/recipes/${encodeURIComponent(recipeId)}`;
const commentPath = (commentId: string) => `/api/admin/comments/${encodeURIComponent(commentId)}`;

@Injectable()
export class HttpModerationGateway implements ModerationGateway {
  private readonly http = inject(HttpClient);

  hideRecipe(recipeId: string): Observable<Recipe> {
    return this.recipeFrom(this.http.put<unknown>(`${recipePath(recipeId)}/hidden`, null));
  }

  restoreRecipe(recipeId: string): Observable<Recipe> {
    return this.recipeFrom(this.http.delete<unknown>(`${recipePath(recipeId)}/hidden`));
  }

  deleteRecipe(recipeId: string): Observable<void> {
    return this.http.delete<unknown>(recipePath(recipeId)).pipe(map(() => undefined));
  }

  hideComment(commentId: string): Observable<RecipeComment> {
    return this.commentFrom(this.http.put<unknown>(`${commentPath(commentId)}/hidden`, null));
  }

  restoreComment(commentId: string): Observable<RecipeComment> {
    return this.commentFrom(this.http.delete<unknown>(`${commentPath(commentId)}/hidden`));
  }

  deleteComment(commentId: string): Observable<void> {
    return this.http.delete<unknown>(commentPath(commentId)).pipe(map(() => undefined));
  }

  hiddenPage(page: number): Observable<HiddenContentPage> {
    return this.http
      .get<unknown>('/api/admin/hidden', { params: { page } })
      .pipe(map((body) => HiddenContentPageSchema.parse(body)));
  }

  private recipeFrom(response: Observable<unknown>): Observable<Recipe> {
    return response.pipe(map((body) => RecipeSchema.parse(body)));
  }

  private commentFrom(response: Observable<unknown>): Observable<RecipeComment> {
    return response.pipe(map((body) => RecipeCommentSchema.parse(body)));
  }
}
