import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormRoot, form } from '@angular/forms/signals';
import { firstValueFrom } from 'rxjs';
import { AppError, toAppError } from '../../../core/http/http-problem';
import { AuthGateway } from '../domain/auth.gateway';
import { authErrorMessage } from '../domain/auth-error-message';
import { AuthCard } from './auth-card';
import { AuthField } from './auth-field';
import { focusFirstInvalidField, newPassword } from './auth-form-rules';

@Component({
  selector: 'app-reset-password-page',
  imports: [FormRoot, RouterLink, AuthCard, AuthField],
  template: `
    <app-auth-card heading="Nouveau mot de passe">
      @if (linkUsable()) {
        @if (failureMessage(); as message) {
          <p
            role="alert"
            class="rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm text-red-100"
          >
            {{ message }}
          </p>
        }

        <form [formRoot]="resetForm" class="space-y-5">
          <app-auth-field
            [field]="resetForm.password"
            inputId="reset-password-password"
            label="Nouveau mot de passe"
            type="password"
            autocomplete="new-password"
          />
          <app-auth-field
            [field]="resetForm.confirmation"
            inputId="reset-password-confirmation"
            label="Confirmer le mot de passe"
            type="password"
            autocomplete="new-password"
          />
          <button
            type="submit"
            [attr.aria-busy]="resetForm().submitting()"
            class="w-full rounded-md bg-red-600 px-4 py-2.5 font-bold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Enregistrer le mot de passe
          </button>
        </form>
      } @else {
        <div class="space-y-3 rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm">
          <p role="alert" class="text-red-100">
            Ce lien de réinitialisation n’est plus valide. Demandez-en un nouveau.
          </p>
          <a
            routerLink="/mot-de-passe-oublie"
            class="inline-block font-semibold text-white underline underline-offset-2 rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Demander un nouveau lien
          </a>
        </div>
      }
    </app-auth-card>
  `,
})
export default class ResetPasswordPage {
  private readonly gateway = inject(AuthGateway);
  private readonly router = inject(Router);
  private readonly token = inject(ActivatedRoute).snapshot.queryParamMap.get('token') || null;

  private readonly tokenRejected = signal(false);
  protected readonly linkUsable = computed(() => this.token !== null && !this.tokenRejected());
  private readonly failure = signal<AppError | null>(null);
  protected readonly failureMessage = computed(() => {
    const error = this.failure();
    return error === null ? null : authErrorMessage(error, 'update');
  });

  private readonly passwords = signal({ password: '', confirmation: '' });
  protected readonly resetForm = form(
    this.passwords,
    (path) => {
      newPassword(path.password, path.confirmation);
    },
    { submission: { action: () => this.resetPassword(), onInvalid: focusFirstInvalidField } },
  );

  private async resetPassword(): Promise<void> {
    if (this.token === null) return;
    this.failure.set(null);
    try {
      await firstValueFrom(
        this.gateway.resetPassword({ newPassword: this.passwords().password, token: this.token }),
        { defaultValue: undefined },
      );
    } catch (cause) {
      const error = toAppError(cause);
      if (error.kind === 'invalid' && error.code === 'INVALID_TOKEN') {
        this.tokenRejected.set(true);
      } else {
        this.failure.set(error);
      }
      return;
    }
    await this.router.navigateByUrl('/connexion', { state: { passwordChanged: true } });
  }
}
