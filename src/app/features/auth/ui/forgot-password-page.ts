import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FormRoot, form } from '@angular/forms/signals';
import { firstValueFrom } from 'rxjs';
import { AppError, toAppError } from '../../../core/http/http-problem';
import { AuthGateway } from '../domain/auth.gateway';
import { authErrorMessage } from '../domain/auth-error-message';
import { AuthCard } from './auth-card';
import { AuthField } from './auth-field';
import { emailAddress, focusFirstInvalidField } from './auth-form-rules';

@Component({
  selector: 'app-forgot-password-page',
  imports: [FormRoot, RouterLink, AuthCard, AuthField],
  template: `
    <app-auth-card [heading]="sent() ? 'Vérifiez votre boîte mail' : 'Mot de passe oublié'">
      @if (sent()) {
        <p class="text-zinc-200">
          Si un compte existe pour cette adresse, un lien pour choisir un nouveau mot de passe vient
          d’y être envoyé.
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

        <form [formRoot]="requestForm" class="space-y-5">
          <app-auth-field
            [field]="requestForm.email"
            inputId="forgot-password-email"
            label="Email"
            type="email"
            autocomplete="email"
          />
          <button
            type="submit"
            [attr.aria-busy]="requestForm().submitting()"
            class="w-full rounded-md bg-red-600 px-4 py-2.5 font-bold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Envoyer le lien
          </button>
        </form>
      }

      <p class="text-sm">
        <a
          routerLink="/connexion"
          class="text-zinc-300 underline underline-offset-2 rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Retour à la connexion
        </a>
      </p>
    </app-auth-card>
  `,
})
export default class ForgotPasswordPage {
  private readonly gateway = inject(AuthGateway);

  protected readonly sent = signal(false);
  private readonly failure = signal<AppError | null>(null);
  protected readonly failureMessage = computed(() => {
    const error = this.failure();
    return error === null ? null : authErrorMessage(error, 'send');
  });

  private readonly request = signal({ email: '' });
  protected readonly requestForm = form(
    this.request,
    (path) => {
      emailAddress(path.email);
    },
    { submission: { action: () => this.requestReset(), onInvalid: focusFirstInvalidField } },
  );

  private async requestReset(): Promise<void> {
    this.failure.set(null);
    try {
      await firstValueFrom(
        this.gateway.requestPasswordReset({
          email: this.request().email,
          redirectTo: '/reinitialiser-mot-de-passe',
        }),
        { defaultValue: undefined },
      );
    } catch (cause) {
      const error = toAppError(cause);
      if (!isUnknownAccount(error)) {
        this.failure.set(error);
        return;
      }
    }
    this.sent.set(true);
  }
}

/** Une adresse inconnue reçoit la même réponse qu'un compte existant : l'écran ne révèle pas qui est inscrit. */
function isUnknownAccount(error: AppError): boolean {
  return error.kind === 'not-found' && error.code === 'USER_NOT_FOUND';
}
