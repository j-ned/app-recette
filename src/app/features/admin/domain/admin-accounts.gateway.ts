import type { Observable } from 'rxjs';
import type { AdminAccountPage, BanAccountInput } from '../../../core/models/admin-account.model';

export type AccountsQuery = Readonly<{ q: string; page: number }>;

export abstract class AdminAccountsGateway {
  /** `q` vide : aucun filtre. */
  abstract page(query: AccountsQuery): Observable<AdminAccountPage>;
  abstract ban(id: string, input: BanAccountInput): Observable<void>;
  abstract unban(id: string): Observable<void>;
  abstract revokeSessions(id: string): Observable<void>;
  abstract removeTwoFactor(id: string): Observable<void>;
  abstract deleteAccount(id: string): Observable<void>;
}
