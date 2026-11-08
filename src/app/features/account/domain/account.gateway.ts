import { Observable } from 'rxjs';
import type { MyRecipes } from '../../../core/models/account.model';

export abstract class AccountGateway {
  abstract updateName(name: string): Observable<void>;
  abstract changeEmail(newEmail: string): Observable<void>;
  abstract myRecipes(): Observable<MyRecipes>;
}
