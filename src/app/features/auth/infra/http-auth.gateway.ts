import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { GetSessionResponse, GetSessionResponseSchema } from '../../../core/models/session.model';
import { AuthGateway } from '../domain/auth.gateway';

@Injectable()
export class HttpAuthGateway implements AuthGateway {
  private readonly http = inject(HttpClient);

  getSession(): Observable<GetSessionResponse> {
    return this.http
      .get<unknown>('/api/auth/get-session')
      .pipe(map((body) => GetSessionResponseSchema.parse(body)));
  }

  signOut(): Observable<void> {
    return this.http.post<unknown>('/api/auth/sign-out', {}).pipe(map(() => undefined));
  }
}
