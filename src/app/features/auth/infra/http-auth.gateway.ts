import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { GetSessionResponse, GetSessionResponseSchema } from '../../../core/models/session.model';
import {
  AuthGateway,
  EmailCredentials,
  NewPasswordRequest,
  PasswordResetRequest,
  SignUpRequest,
  VerificationEmailRequest,
} from '../domain/auth.gateway';

@Injectable()
export class HttpAuthGateway implements AuthGateway {
  private readonly http = inject(HttpClient);

  getSession(): Observable<GetSessionResponse> {
    return this.http
      .get<unknown>('/api/auth/get-session')
      .pipe(map((body) => GetSessionResponseSchema.parse(body)));
  }

  signInWithEmail(credentials: EmailCredentials): Observable<void> {
    return this.http
      .post<unknown>('/api/auth/sign-in/email', {
        email: credentials.email,
        password: credentials.password,
      })
      .pipe(map(() => undefined));
  }

  sendVerificationEmail(request: VerificationEmailRequest): Observable<void> {
    return this.http
      .post<unknown>('/api/auth/send-verification-email', {
        email: request.email,
        callbackURL: request.callbackURL,
      })
      .pipe(map(() => undefined));
  }

  signUp(request: SignUpRequest): Observable<void> {
    return this.http
      .post<unknown>('/api/auth/sign-up/email', {
        name: request.name,
        email: request.email,
        password: request.password,
        callbackURL: request.callbackURL,
      })
      .pipe(map(() => undefined));
  }

  requestPasswordReset(request: PasswordResetRequest): Observable<void> {
    return this.http
      .post<unknown>('/api/auth/request-password-reset', {
        email: request.email,
        redirectTo: request.redirectTo,
      })
      .pipe(map(() => undefined));
  }

  resetPassword(request: NewPasswordRequest): Observable<void> {
    return this.http
      .post<unknown>('/api/auth/reset-password', {
        newPassword: request.newPassword,
        token: request.token,
      })
      .pipe(map(() => undefined));
  }

  signOut(): Observable<void> {
    return this.http.post<unknown>('/api/auth/sign-out', {}).pipe(map(() => undefined));
  }
}
