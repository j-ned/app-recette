import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormRoot, form, required } from '@angular/forms/signals';
import { firstValueFrom, map } from 'rxjs';
import * as z from 'zod';
import { toAppError } from '../../../core/http/http-problem';
import { NotificationStore } from '../../../core/notifications/notification-store';
import { AuthGateway, type SignInOutcome } from '../domain/auth.gateway';
import { returnUrlQuery, safeReturnUrl } from '../domain/return-url';
import { type SignInFailure, signInFailureMessage } from '../domain/sign-in-failure';
import { withSignInMarker, withoutSignInMarker } from '../domain/sign-in-marker';
import { signedInNotice } from '../domain/signed-in-notice';
import { BrowserLocation } from '../infra/browser-location';
import { SessionStore } from '../session.store';
import { AuthCard } from './auth-card';
import { LegalConsentLinks } from '../../legal/ui/legal-consent-links';
import { AuthField } from './auth-field';
import { emailAddress, focusFirstInvalidField } from './auth-form-rules';

type ResendState = 'idle' | 'sending' | 'sent' | 'failed';
type MagicLinkState = 'idle' | 'sending' | 'sent';

const ERROR_CALLBACK_URL = '/connexion';

const PasswordChangedStateSchema = z.object({ passwordChanged: z.literal(true) });

@Component({
  selector: 'app-sign-in-page',
  imports: [FormRoot, RouterLink, AuthCard, AuthField, LegalConsentLinks],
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

      @if (magicLink() === 'sent') {
        <p role="status" class="text-sm text-green-300">
          Si cette adresse peut être utilisée, un lien de connexion vient d’y être envoyé.
        </p>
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
        <button
          type="button"
          (click)="requestMagicLink()"
          [attr.aria-busy]="magicLink() === 'sending'"
          class="w-full rounded-md border border-zinc-500 px-4 py-2.5 font-semibold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Recevoir un lien de connexion
        </button>
      </form>
      <button
        type="button"
        (click)="continueWithGoogle()"
        [attr.aria-busy]="redirectingToGoogle()"
        class="w-full rounded-md bg-white px-4 py-2.5 font-semibold text-zinc-950 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        Continuer avec Google
      </button>
      <div class="space-y-2 text-sm text-zinc-300">
        <p>
          En créant votre compte avec Google ou par lien de connexion, vous acceptez les conditions
          générales d’utilisation et la politique de confidentialité.
        </p>
        <app-legal-consent-links />
      </div>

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
          [queryParams]="returnQuery()"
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
  private readonly notifications = inject(NotificationStore);
  private readonly router = inject(Router);
  private readonly location = inject(BrowserLocation);
  private readonly route = inject(ActivatedRoute);
  private readonly returnUrl = toSignal(
    this.route.queryParamMap.pipe(
      map((params) => withoutSignInMarker(safeReturnUrl(params.get('returnUrl')))),
    ),
    { requireSync: true },
  );
  protected readonly returnQuery = computed(() => returnUrlQuery(this.returnUrl()));

  protected readonly passwordChanged = PasswordChangedStateSchema.safeParse(
    this.router.currentNavigation()?.extras.state,
  ).success;

  protected readonly failure = signal<SignInFailure | null>(returnFailure(this.route));
  protected readonly failureMessage = computed(() => {
    const failure = this.failure();
    return failure === null ? '' : signInFailureMessage(failure);
  });
  protected readonly canResendVerification = computed(() => {
    const failure = this.failure();
    return (
      failure?.source === 'password' &&
      failure.error.kind === 'forbidden' &&
      failure.error.code === 'EMAIL_NOT_VERIFIED'
    );
  });
  protected readonly resend = signal<ResendState>('idle');
  protected readonly magicLink = signal<MagicLinkState>('idle');
  protected readonly redirectingToGoogle = signal(false);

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
          callbackURL: withSignInMarker(this.returnUrl()),
        }),
        { defaultValue: undefined },
      );
      this.resend.set('sent');
    } catch {
      this.resend.set('failed');
    }
  }

  protected async requestMagicLink(): Promise<void> {
    if (this.magicLink() === 'sending') return;
    const email = this.signInForm.email();
    email.markAsTouched();
    if (email.invalid()) {
      email.focusBoundControl();
      return;
    }
    this.failure.set(null);
    this.magicLink.set('sending');
    try {
      await firstValueFrom(
        this.gateway.requestMagicLink({
          email: this.credentials().email,
          callbackURL: withSignInMarker(this.returnUrl()),
          errorCallbackURL: ERROR_CALLBACK_URL,
        }),
        { defaultValue: undefined },
      );
      this.magicLink.set('sent');
    } catch (cause) {
      this.magicLink.set('idle');
      this.failure.set({ source: 'magic-link', error: toAppError(cause) });
    }
  }

  protected async continueWithGoogle(): Promise<void> {
    if (this.redirectingToGoogle()) return;
    this.failure.set(null);
    this.redirectingToGoogle.set(true);
    try {
      const url = await firstValueFrom(
        this.gateway.googleSignInUrl({
          callbackURL: withSignInMarker(this.returnUrl()),
          errorCallbackURL: ERROR_CALLBACK_URL,
        }),
      );
      this.location.assign(url);
    } catch (cause) {
      this.redirectingToGoogle.set(false);
      this.failure.set({ source: 'google', error: toAppError(cause) });
    }
  }

  private async signIn(): Promise<void> {
    this.failure.set(null);
    this.resend.set('idle');
    let outcome: SignInOutcome;
    try {
      outcome = await firstValueFrom(this.gateway.signInWithEmail(this.credentials()));
    } catch (cause) {
      this.failure.set({ source: 'password', error: toAppError(cause) });
      return;
    }
    if (outcome.kind === 'second-factor') {
      await this.router.navigate(['/connexion/second-facteur'], {
        queryParams: this.returnQuery(),
      });
      return;
    }
    await this.session.refresh();
    const user = this.session.user();
    if (user !== null) {
      this.notifications.notify(signedInNotice(user.name));
      await this.router.navigateByUrl(this.returnUrl());
    } else {
      this.failure.set({ source: 'password', error: { kind: 'server' } });
    }
  }
}

function returnFailure(route: ActivatedRoute): SignInFailure | null {
  const code = route.snapshot.queryParamMap.get('error');
  return code === null ? null : { source: 'return', code };
}
