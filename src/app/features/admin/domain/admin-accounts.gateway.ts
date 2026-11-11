import type { Observable } from 'rxjs';
import type { AdminAccountPage } from '../../../core/models/admin-account.model';

export type AccountsQuery = Readonly<{ q: string; page: number }>;

export abstract class AdminAccountsGateway {
  /** `q` vide : aucun filtre. */
  abstract page(query: AccountsQuery): Observable<AdminAccountPage>;
}
