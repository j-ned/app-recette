import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { type Observable, map } from 'rxjs';
import { CommentsGateway } from '../domain/comments.gateway';
import { type CommentPage, CommentPageSchema } from '../../../core/models/recipe-comment.model';

const PAGE_SIZE = 10;

@Injectable({ providedIn: 'root' })
export class HttpCommentsGateway implements CommentsGateway {
  private readonly http = inject(HttpClient);

  page(recipeId: string, cursor: string | null): Observable<CommentPage> {
    const limited = new HttpParams().set('limit', PAGE_SIZE);
    return this.http
      .get<unknown>(`/api/recipes/${encodeURIComponent(recipeId)}/comments`, {
        params: cursor === null ? limited : limited.set('cursor', cursor),
      })
      .pipe(map((body) => CommentPageSchema.parse(body)));
  }
}
