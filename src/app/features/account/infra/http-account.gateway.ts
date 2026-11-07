import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { AccountGateway } from '../domain/account.gateway';

@Injectable()
export class HttpAccountGateway implements AccountGateway {
  private readonly http = inject(HttpClient);

  updateName(name: string): Observable<void> {
    return this.http.post<unknown>('/api/auth/update-user', { name }).pipe(map(() => undefined));
  }
}
