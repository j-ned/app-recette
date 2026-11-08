import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import {
  type DeviceSession,
  DeviceSessionsSchema,
  type LinkedAccount,
  LinkedAccountsSchema,
} from '../../../core/models/account.model';
import { type ChangePasswordRequest, SecurityGateway } from '../domain/security.gateway';

@Injectable()
export class HttpSecurityGateway implements SecurityGateway {
  private readonly http = inject(HttpClient);

  linkedAccounts(): Observable<readonly LinkedAccount[]> {
    return this.http
      .get<unknown>('/api/auth/list-accounts')
      .pipe(map((body) => LinkedAccountsSchema.parse(body)));
  }

  changePassword(request: ChangePasswordRequest): Observable<void> {
    return this.http
      .post<unknown>('/api/auth/change-password', {
        currentPassword: request.currentPassword,
        newPassword: request.newPassword,
        revokeOtherSessions: request.revokeOtherSessions,
      })
      .pipe(map(() => undefined));
  }

  setPassword(newPassword: string): Observable<void> {
    return this.http.post<unknown>('/api/me/password', { newPassword }).pipe(map(() => undefined));
  }

  deviceSessions(): Observable<readonly DeviceSession[]> {
    return this.http
      .get<unknown>('/api/me/sessions')
      .pipe(map((body) => DeviceSessionsSchema.parse(body)));
  }

  revokeSession(sessionId: string): Observable<void> {
    return this.http
      .delete<unknown>(`/api/me/sessions/${encodeURIComponent(sessionId)}`)
      .pipe(map(() => undefined));
  }

  revokeOtherSessions(): Observable<void> {
    return this.http
      .post<unknown>('/api/auth/revoke-other-sessions', {})
      .pipe(map(() => undefined));
  }
}
