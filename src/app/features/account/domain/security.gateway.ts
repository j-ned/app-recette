import { Observable } from 'rxjs';
import type { DeviceSession, LinkedAccount } from '../../../core/models/account.model';

export interface ChangePasswordRequest {
  readonly currentPassword: string;
  readonly newPassword: string;
  readonly revokeOtherSessions: boolean;
}

export abstract class SecurityGateway {
  abstract linkedAccounts(): Observable<readonly LinkedAccount[]>;
  abstract changePassword(request: ChangePasswordRequest): Observable<void>;
  abstract setPassword(newPassword: string): Observable<void>;
  abstract googleLinkUrl(): Observable<string>;
  abstract unlink(accountId: string): Observable<void>;
  abstract deviceSessions(): Observable<readonly DeviceSession[]>;
  abstract revokeSession(sessionId: string): Observable<void>;
  abstract revokeOtherSessions(): Observable<void>;
}
