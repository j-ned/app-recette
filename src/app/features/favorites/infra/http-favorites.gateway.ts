import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { FavoritesGateway } from '../domain/favorites.gateway';
import { FavoriteIdsResponseSchema } from '../../../core/models/favorite.model';

const FAVORITES_URL = '/api/me/favorites';

@Injectable({ providedIn: 'root' })
export class HttpFavoritesGateway implements FavoritesGateway {
  private readonly http = inject(HttpClient);

  list(): Observable<readonly string[]> {
    return this.http.get<unknown>(FAVORITES_URL).pipe(map(recipeIdsOf));
  }

  add(id: string): Observable<void> {
    return this.http.put<unknown>(favoriteUrl(id), null).pipe(map(() => undefined));
  }

  remove(id: string): Observable<void> {
    return this.http.delete<unknown>(favoriteUrl(id)).pipe(map(() => undefined));
  }

  merge(ids: readonly string[]): Observable<readonly string[]> {
    return this.http
      .post<unknown>(`${FAVORITES_URL}/merge`, { recipeIds: ids })
      .pipe(map(recipeIdsOf));
  }
}

const favoriteUrl = (id: string): string => `${FAVORITES_URL}/${encodeURIComponent(id)}`;

const recipeIdsOf = (body: unknown): readonly string[] =>
  FavoriteIdsResponseSchema.parse(body).recipeIds;
