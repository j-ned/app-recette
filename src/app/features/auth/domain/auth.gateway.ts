import { Observable } from 'rxjs';
import { GetSessionResponse } from '../../../core/models/session.model';

export abstract class AuthGateway {
  abstract getSession(): Observable<GetSessionResponse>;
  abstract signOut(): Observable<void>;
}
