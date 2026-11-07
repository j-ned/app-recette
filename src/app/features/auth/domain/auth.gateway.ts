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

export interface SignUpRequest {
  readonly name: string;
  readonly email: string;
  readonly password: string;
  readonly callbackURL: string;
}

export interface PasswordResetRequest {
  readonly email: string;
  readonly redirectTo: string;
}

export interface NewPasswordRequest {
  readonly newPassword: string;
  readonly token: string;
}

export abstract class AuthGateway {
  abstract getSession(): Observable<GetSessionResponse>;
  abstract signInWithEmail(credentials: EmailCredentials): Observable<void>;
  abstract sendVerificationEmail(request: VerificationEmailRequest): Observable<void>;
  abstract signUp(request: SignUpRequest): Observable<void>;
  abstract requestPasswordReset(request: PasswordResetRequest): Observable<void>;
  abstract resetPassword(request: NewPasswordRequest): Observable<void>;
  abstract signOut(): Observable<void>;
}
