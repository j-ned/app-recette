import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { type Observable, map } from 'rxjs';
import {
  type AdminAccountPage,
  AdminAccountPageSchema,
} from '../../../core/models/admin-account.model';
import { type AccountsQuery, AdminAccountsGateway } from '../domain/admin-accounts.gateway';

@Injectable()
export class HttpAdminAccountsGateway implements AdminAccountsGateway {
  private readonly http = inject(HttpClient);

  page({ q, page }: AccountsQuery): Observable<AdminAccountPage> {
    const paged = new HttpParams().set('page', page);
    return this.http
      .get<unknown>('/api/admin/accounts', { params: q === '' ? paged : paged.set('q', q) })
      .pipe(map((body) => AdminAccountPageSchema.parse(body)));
  }
}
