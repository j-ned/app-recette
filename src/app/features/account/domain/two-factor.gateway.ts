import { Observable } from 'rxjs';
import type { TwoFactorEnrollment } from '../../../core/models/account.model';

export abstract class TwoFactorGateway {
  abstract enable(password: string): Observable<TwoFactorEnrollment>;
  abstract confirm(code: string): Observable<void>;
  abstract disable(password: string): Observable<void>;
  abstract regenerateBackupCodes(password: string): Observable<readonly string[]>;
}
