import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { type Observable, map } from 'rxjs';
import { CommentsGateway } from '../domain/comments.gateway';
import {
  type CommentPage,
  CommentPageSchema,
  type CreateCommentInput,
  type RecipeComment,
  RecipeCommentSchema,
  type UpdateCommentInput,
} from '../../../core/models/recipe-comment.model';

const PAGE_SIZE = 10;

const commentPath = (commentId: string) => `/api/comments/${encodeURIComponent(commentId)}`;

@Injectable({ providedIn: 'root' })
export class HttpCommentsGateway implements CommentsGateway {
  private readonly http = inject(HttpClient);

  page(recipeId: string, cursor: string | null): Observable<CommentPage> {
    const limited = new HttpParams().set('limit', PAGE_SIZE);
    return this.http
      .get<unknown>(this.recipeCommentsPath(recipeId), {
        params: cursor === null ? limited : limited.set('cursor', cursor),
      })
      .pipe(map((body) => CommentPageSchema.parse(body)));
  }

  create(recipeId: string, input: CreateCommentInput): Observable<RecipeComment> {
    return this.http
      .post<unknown>(this.recipeCommentsPath(recipeId), input)
      .pipe(map((body) => RecipeCommentSchema.parse(body)));
  }

  update(commentId: string, input: UpdateCommentInput): Observable<RecipeComment> {
    return this.http
      .patch<unknown>(commentPath(commentId), input)
      .pipe(map((body) => RecipeCommentSchema.parse(body)));
  }

  remove(commentId: string): Observable<void> {
    return this.http.delete<unknown>(commentPath(commentId)).pipe(map(() => undefined));
  }

  private recipeCommentsPath(recipeId: string): string {
    return `/api/recipes/${encodeURIComponent(recipeId)}/comments`;
  }
}
