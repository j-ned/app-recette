import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import * as z from 'zod';
import {
  GetSessionResponse,
  GetSessionResponseSchema,
  SignInResponseSchema,
} from '../../../core/models/session.model';
import {
  AuthGateway,
  EmailCredentials,
  MagicLinkRequest,
  NewPasswordRequest,
  PasswordResetRequest,
  SignInOutcome,
  SignUpRequest,
  SocialSignInRequest,
  VerificationEmailRequest,
} from '../domain/auth.gateway';

// Navigue vers cette adresse : tout autre schéma ou hôte serait un XSS (javascript:) ou une redirection ouverte.
export const GoogleAuthorizationSchema = z.object({
  url: z.url({ protocol: /^https$/, hostname: /^accounts\.google\.com$/ }),
});

@Injectable()
export class HttpAuthGateway implements AuthGateway {
  private readonly http = inject(HttpClient);

  getSession(): Observable<GetSessionResponse> {
    return this.http
      .get<unknown>('/api/auth/get-session')
      .pipe(map((body) => GetSessionResponseSchema.parse(body)));
  }

  signInWithEmail(credentials: EmailCredentials): Observable<SignInOutcome> {
    return this.http
      .post<unknown>('/api/auth/sign-in/email', {
        email: credentials.email,
        password: credentials.password,
      })
      .pipe(
        map((body) =>
          'twoFactorRedirect' in SignInResponseSchema.parse(body)
            ? { kind: 'second-factor' }
            : { kind: 'signed-in' },
        ),
      );
  }

  verifyTotp(code: string): Observable<void> {
    return this.http
      .post<unknown>('/api/auth/two-factor/verify-totp', { code })
      .pipe(map(() => undefined));
  }

  verifyBackupCode(code: string): Observable<void> {
    return this.http
      .post<unknown>('/api/auth/two-factor/verify-backup-code', { code })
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

  requestMagicLink(request: MagicLinkRequest): Observable<void> {
    return this.http
      .post<unknown>('/api/auth/sign-in/magic-link', {
        email: request.email,
        callbackURL: request.callbackURL,
        errorCallbackURL: request.errorCallbackURL,
      })
      .pipe(map(() => undefined));
  }

  googleSignInUrl(request: SocialSignInRequest): Observable<string> {
    return this.http
      .post<unknown>('/api/auth/sign-in/social', {
        provider: 'google',
        callbackURL: request.callbackURL,
        errorCallbackURL: request.errorCallbackURL,
        disableRedirect: true,
      })
      .pipe(map((body) => GoogleAuthorizationSchema.parse(body).url));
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
