import {
  Component,
  ElementRef,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { FormField, FormRoot, email, form, required } from '@angular/forms/signals';
import { firstValueFrom, map } from 'rxjs';
import { AppError, toAppError } from '../../../core/http/http-problem';
import { AuthGateway } from '../domain/auth.gateway';
import { authErrorMessage } from '../domain/auth-error-message';
import { safeReturnUrl } from '../domain/return-url';
import { SessionStore } from '../session.store';

type ResendState = 'idle' | 'sending' | 'sent' | 'failed';

@Component({
  selector: 'app-sign-in-page',
  imports: [FormRoot, FormField],
  host: { class: 'block px-4 pt-28 pb-20' },
  template: `
    <section
      aria-labelledby="sign-in-title"
      class="mx-auto max-w-md space-y-6 rounded-xl border border-zinc-800 bg-zinc-950/80 p-6 sm:p-8"
    >
      <h1
        #title
        id="sign-in-title"
        tabindex="-1"
        class="text-3xl font-black tracking-tight text-white focus:outline-none"
      >
        Connexion
      </h1>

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
        <div class="space-y-1.5">
          <label for="sign-in-email" class="block text-sm font-medium text-zinc-200">Email</label>
          <input
            id="sign-in-email"
            type="email"
            autocomplete="email"
            [formField]="signInForm.email"
            [attr.aria-invalid]="emailInvalid()"
            [attr.aria-describedby]="emailInvalid() ? 'sign-in-email-error' : null"
            class="w-full rounded-md border border-zinc-600 bg-zinc-900 px-3 py-2 text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          />
          @if (emailInvalid()) {
            <p id="sign-in-email-error" class="text-sm text-red-300">
              Saisissez une adresse email valide.
            </p>
          }
        </div>

        <div class="space-y-1.5">
          <label for="sign-in-password" class="block text-sm font-medium text-zinc-200">
            Mot de passe
          </label>
          <input
            id="sign-in-password"
            type="password"
            autocomplete="current-password"
            [formField]="signInForm.password"
            [attr.aria-invalid]="passwordInvalid()"
            [attr.aria-describedby]="passwordInvalid() ? 'sign-in-password-error' : null"
            class="w-full rounded-md border border-zinc-600 bg-zinc-900 px-3 py-2 text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          />
          @if (passwordInvalid()) {
            <p id="sign-in-password-error" class="text-sm text-red-300">
              Saisissez votre mot de passe.
            </p>
          }
        </div>

        <button
          type="submit"
          [attr.aria-busy]="signInForm().submitting()"
          class="w-full rounded-md bg-red-600 px-4 py-2.5 font-bold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Se connecter
        </button>
      </form>
    </section>
  `,
})
export default class SignInPage {
  private readonly gateway = inject(AuthGateway);
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  private readonly title = viewChild.required<ElementRef<HTMLHeadingElement>>('title');

  private readonly returnUrl = toSignal(
    inject(ActivatedRoute).queryParamMap.pipe(
      map((params) => safeReturnUrl(params.get('returnUrl'))),
    ),
    { requireSync: true },
  );

  protected readonly failure = signal<AppError | null>(null);
  protected readonly failureMessage = computed(() => {
    const error = this.failure();
    return error === null ? '' : authErrorMessage(error);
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
      required(path.email);
      email(path.email);
      required(path.password);
    },
    { submission: { action: () => this.signIn() } },
  );
  protected readonly emailInvalid = computed(
    () => this.signInForm.email().invalid() && this.signInForm.email().touched(),
  );
  protected readonly passwordInvalid = computed(
    () => this.signInForm.password().invalid() && this.signInForm.password().touched(),
  );

  constructor() {
    afterNextRender(() => {
      this.title().nativeElement.focus();
    });
  }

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
