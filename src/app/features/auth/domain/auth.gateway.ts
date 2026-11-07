import { Observable } from 'rxjs';
import { GetSessionResponse } from '../../../core/models/session.model';

export interface EmailCredentials {
  readonly email: string;
  readonly password: string;
}

export interface VerificationEmailRequest {
  readonly email: string;
  readonly callbackURL: string;
}

export abstract class AuthGateway {
  abstract getSession(): Observable<GetSessionResponse>;
  abstract signInWithEmail(credentials: EmailCredentials): Observable<void>;
  abstract sendVerificationEmail(request: VerificationEmailRequest): Observable<void>;
  abstract signOut(): Observable<void>;
}
