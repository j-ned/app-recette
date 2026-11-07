import { Observable } from 'rxjs';

export abstract class AccountGateway {
  abstract updateName(name: string): Observable<void>;
}
