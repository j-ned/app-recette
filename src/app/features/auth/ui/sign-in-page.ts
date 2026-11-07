import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormRoot, form, required } from '@angular/forms/signals';
import { firstValueFrom, map } from 'rxjs';
import { z } from 'zod';
import { AppError, toAppError } from '../../../core/http/http-problem';
import { AuthGateway } from '../domain/auth.gateway';
import { authErrorMessage } from '../domain/auth-error-message';
import { safeReturnUrl } from '../domain/return-url';
import { SessionStore } from '../session.store';
import { AuthCard } from './auth-card';
import { AuthField } from './auth-field';
import { emailAddress, focusFirstInvalidField } from './auth-form-rules';

type ResendState = 'idle' | 'sending' | 'sent' | 'failed';

const PasswordChangedStateSchema = z.object({ passwordChanged: z.literal(true) });

@Component({
  selector: 'app-sign-in-page',
  imports: [FormRoot, RouterLink, AuthCard, AuthField],
  template: `
    <app-auth-card heading="Connexion">
      @if (passwordChanged) {
        <p role="status" class="text-sm text-green-300">
          Votre mot de passe a été modifié. Vous pouvez vous connecter.
        </p>
      }

      @if (failure()) {
        <div class="space-y-3 rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm">
          <p role="alert" class="text-red-100">{{ failureMessage() }}</p>
          @if (canResendVerification()) {
            <button
              type="button"
              (click)="resendVerification()"
              class="font-semibold text-white underline underline-offset-2 cursor-pointer rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              Renvoyer l’email de vérification
            </button>
          }
        </div>
      }

      @switch (resend()) {
        @case ('sent') {
          <p role="status" class="text-sm text-green-300">
            Email de vérification renvoyé. Consultez votre boîte de réception.
          </p>
        }
        @case ('failed') {
          <p role="status" class="text-sm text-red-300">
            L’email n’a pas pu être renvoyé. Réessayez plus tard.
          </p>
        }
      }

      <form [formRoot]="signInForm" class="space-y-5">
        <app-auth-field
          [field]="signInForm.email"
          inputId="sign-in-email"
          label="Email"
          type="email"
          autocomplete="email"
        />
        <app-auth-field
          [field]="signInForm.password"
          inputId="sign-in-password"
          label="Mot de passe"
          type="password"
          autocomplete="current-password"
        />
        <button
          type="submit"
          [attr.aria-busy]="signInForm().submitting()"
          class="w-full rounded-md bg-red-600 px-4 py-2.5 font-bold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Se connecter
        </button>
      </form>

      <p class="text-sm">
        <a
          routerLink="/mot-de-passe-oublie"
          class="text-zinc-300 underline underline-offset-2 rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Mot de passe oublié ?
        </a>
      </p>
      <p class="text-sm text-zinc-300">
        Pas encore de compte ?
        <a
          routerLink="/inscription"
          class="font-semibold text-white underline underline-offset-2 rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Créer un compte
        </a>
      </p>
    </app-auth-card>
  `,
})
export default class SignInPage {
  private readonly gateway = inject(AuthGateway);
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  private readonly returnUrl = toSignal(
    inject(ActivatedRoute).queryParamMap.pipe(
      map((params) => safeReturnUrl(params.get('returnUrl'))),
    ),
    { requireSync: true },
  );

  protected readonly passwordChanged = PasswordChangedStateSchema.safeParse(
    this.router.currentNavigation()?.extras.state,
  ).success;

  protected readonly failure = signal<AppError | null>(null);
  protected readonly failureMessage = computed(() => {
    const error = this.failure();
    return error === null ? '' : authErrorMessage(error, 'sign-in');
  });
  protected readonly canResendVerification = computed(() => {
    const error = this.failure();
    return error?.kind === 'forbidden' && error.code === 'EMAIL_NOT_VERIFIED';
  });
  protected readonly resend = signal<ResendState>('idle');

  private readonly credentials = signal({ email: '', password: '' });
  protected readonly signInForm = form(
    this.credentials,
    (path) => {
      emailAddress(path.email);
      required(path.password, { message: 'Saisissez votre mot de passe.' });
    },
    { submission: { action: () => this.signIn(), onInvalid: focusFirstInvalidField } },
  );

  protected async resendVerification(): Promise<void> {
    if (this.resend() === 'sending') return;
    this.resend.set('sending');
    try {
      await firstValueFrom(
        this.gateway.sendVerificationEmail({
          email: this.credentials().email,
          callbackURL: this.returnUrl(),
        }),
        { defaultValue: undefined },
      );
      this.resend.set('sent');
    } catch {
      this.resend.set('failed');
    }
  }

  private async signIn(): Promise<void> {
    this.failure.set(null);
    this.resend.set('idle');
    try {
      await firstValueFrom(this.gateway.signInWithEmail(this.credentials()), {
        defaultValue: undefined,
      });
    } catch (cause) {
      this.failure.set(toAppError(cause));
      return;
    }
    await this.session.refresh();
    if (this.session.isAuthenticated()) {
      await this.router.navigateByUrl(this.returnUrl());
    } else {
      this.failure.set({ kind: 'server' });
    }
  }
}
