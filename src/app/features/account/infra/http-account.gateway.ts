import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { type MyRecipes, MyRecipesResponseSchema } from '../../../core/models/account.model';
import { AccountGateway } from '../domain/account.gateway';

@Injectable()
export class HttpAccountGateway implements AccountGateway {
  private readonly http = inject(HttpClient);

  updateName(name: string): Observable<void> {
    return this.http.post<unknown>('/api/auth/update-user', { name }).pipe(map(() => undefined));
  }

  myRecipes(): Observable<MyRecipes> {
    return this.http
      .get<unknown>('/api/me/recipes')
      .pipe(map((body) => MyRecipesResponseSchema.parse(body)));
  }
}
