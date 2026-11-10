import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormRoot, form, required } from '@angular/forms/signals';
import { firstValueFrom, map } from 'rxjs';
import { AppError, toAppError } from '../../../core/http/http-problem';
import { AuthGateway } from '../domain/auth.gateway';
import { authErrorMessage } from '../domain/auth-error-message';
import { returnUrlQuery, safeReturnUrl } from '../domain/return-url';
import { withSignInMarker, withoutSignInMarker } from '../domain/sign-in-marker';
import { AuthCard } from './auth-card';
import { AuthField } from './auth-field';
import { emailAddress, focusFirstInvalidField, newPassword } from './auth-form-rules';

@Component({
  selector: 'app-sign-up-page',
  imports: [FormRoot, RouterLink, AuthCard, AuthField],
  template: `
    <app-auth-card [heading]="sent() ? 'Vérifiez votre boîte mail' : 'Créer un compte'">
      @if (sent()) {
        <p class="text-zinc-200">
          Si cette adresse peut être utilisée, un lien pour activer votre compte vient d’y être
          envoyé.
        </p>
      } @else {
        @if (failureMessage(); as message) {
          <p
            role="alert"
            class="rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm text-red-100"
          >
            {{ message }}
          </p>
        }

        <form [formRoot]="signUpForm" class="space-y-5">
          <app-auth-field
            [field]="signUpForm.name"
            inputId="sign-up-name"
            label="Nom"
            type="text"
            autocomplete="name"
          />
          <app-auth-field
            [field]="signUpForm.email"
            inputId="sign-up-email"
            label="Email"
            type="email"
            autocomplete="email"
          />
          <app-auth-field
            [field]="signUpForm.password"
            inputId="sign-up-password"
            label="Mot de passe"
            type="password"
            autocomplete="new-password"
          />
          <app-auth-field
            [field]="signUpForm.confirmation"
            inputId="sign-up-confirmation"
            label="Confirmer le mot de passe"
            type="password"
            autocomplete="new-password"
          />
          <button
            type="submit"
            [attr.aria-busy]="signUpForm().submitting()"
            class="w-full rounded-md bg-red-600 px-4 py-2.5 font-bold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Créer mon compte
          </button>
        </form>
      }

      <p class="text-sm text-zinc-300">
        Déjà un compte ?
        <a
          routerLink="/connexion"
          [queryParams]="returnQuery()"
          class="font-semibold text-white underline underline-offset-2 rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Se connecter
        </a>
      </p>
    </app-auth-card>
  `,
})
export default class SignUpPage {
  private readonly gateway = inject(AuthGateway);
  private readonly returnUrl = toSignal(
    inject(ActivatedRoute).queryParamMap.pipe(
      map((params) => withoutSignInMarker(safeReturnUrl(params.get('returnUrl')))),
    ),
    { requireSync: true },
  );
  protected readonly returnQuery = computed(() => returnUrlQuery(this.returnUrl()));

  protected readonly sent = signal(false);
  private readonly failure = signal<AppError | null>(null);
  protected readonly failureMessage = computed(() => {
    const error = this.failure();
    return error === null ? null : authErrorMessage(error, 'sign-up');
  });

  private readonly account = signal({ name: '', email: '', password: '', confirmation: '' });
  protected readonly signUpForm = form(
    this.account,
    (path) => {
      required(path.name, { message: 'Saisissez votre nom.' });
      emailAddress(path.email);
      newPassword(path.password, path.confirmation);
    },
    { submission: { action: () => this.signUp(), onInvalid: focusFirstInvalidField } },
  );

  private async signUp(): Promise<void> {
    this.failure.set(null);
    const { name, email, password } = this.account();
    try {
      await firstValueFrom(
        this.gateway.signUp({
          name,
          email,
          password,
          callbackURL: withSignInMarker(this.returnUrl()),
        }),
        { defaultValue: undefined },
      );
    } catch (cause) {
      const error = toAppError(cause);
      if (!isExistingAccount(error)) {
        this.failure.set(error);
        return;
      }
    }
    this.sent.set(true);
  }
}

/** Un compte existant reçoit la même réponse qu'un nouveau : l'écran ne révèle pas qui est inscrit. */
function isExistingAccount(error: AppError): boolean {
  return error.kind === 'invalid' && error.code === 'USER_ALREADY_EXISTS';
}
