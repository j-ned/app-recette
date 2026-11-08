import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import {
  BackupCodesResponseSchema,
  TwoFactorEnableResponseSchema,
  type TwoFactorEnrollment,
} from '../../../core/models/account.model';
import { TwoFactorGateway } from '../domain/two-factor.gateway';

@Injectable()
export class HttpTwoFactorGateway implements TwoFactorGateway {
  private readonly http = inject(HttpClient);

  enable(password: string): Observable<TwoFactorEnrollment> {
    return this.http
      .post<unknown>('/api/auth/two-factor/enable', { password })
      .pipe(map((body) => TwoFactorEnableResponseSchema.parse(body)));
  }

  confirm(code: string): Observable<void> {
    return this.http
      .post<unknown>('/api/auth/two-factor/verify-totp', { code })
      .pipe(map(() => undefined));
  }

  disable(password: string): Observable<void> {
    return this.http
      .post<unknown>('/api/auth/two-factor/disable', { password })
      .pipe(map(() => undefined));
  }

  regenerateBackupCodes(password: string): Observable<readonly string[]> {
    return this.http
      .post<unknown>('/api/auth/two-factor/generate-backup-codes', { password })
      .pipe(map((body) => BackupCodesResponseSchema.parse(body).backupCodes));
  }
}
