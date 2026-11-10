import { Observable } from 'rxjs';
import type { MyRecipes } from '../../../core/models/account.model';

export abstract class AccountGateway {
  abstract updateName(name: string): Observable<void>;
  abstract changeEmail(newEmail: string): Observable<void>;
  abstract myRecipes(): Observable<MyRecipes>;
  /** Sans mot de passe, le serveur exige une session fraîche. */
  abstract deleteAccount(password?: string): Observable<void>;
  abstract setAvatar(uploadId: string): Observable<void>;
  abstract removeAvatar(): Observable<void>;
}
