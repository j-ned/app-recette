import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { type Observable, map } from 'rxjs';
import {
  type AdminAccountPage,
  AdminAccountPageSchema,
  type BanAccountInput,
} from '../../../core/models/admin-account.model';
import { type AccountsQuery, AdminAccountsGateway } from '../domain/admin-accounts.gateway';

const ACCOUNTS_PATH = '/api/admin/accounts';

const accountPathOf = (id: string): string => `${ACCOUNTS_PATH}/${encodeURIComponent(id)}`;

@Injectable()
export class HttpAdminAccountsGateway implements AdminAccountsGateway {
  private readonly http = inject(HttpClient);

  page({ q, page }: AccountsQuery): Observable<AdminAccountPage> {
    const paged = new HttpParams().set('page', page);
    return this.http
      .get<unknown>(ACCOUNTS_PATH, { params: q === '' ? paged : paged.set('q', q) })
      .pipe(map((body) => AdminAccountPageSchema.parse(body)));
  }

  ban(id: string, input: BanAccountInput): Observable<void> {
    return this.http.post<unknown>(`${accountPathOf(id)}/ban`, input).pipe(map(() => undefined));
  }

  unban(id: string): Observable<void> {
    return this.delete(`${accountPathOf(id)}/ban`);
  }

  revokeSessions(id: string): Observable<void> {
    return this.delete(`${accountPathOf(id)}/sessions`);
  }

  removeTwoFactor(id: string): Observable<void> {
    return this.delete(`${accountPathOf(id)}/two-factor`);
  }

  deleteAccount(id: string): Observable<void> {
    return this.delete(accountPathOf(id));
  }

  private delete(path: string): Observable<void> {
    return this.http.delete<unknown>(path).pipe(map(() => undefined));
  }
}
