import { Component, ElementRef, Injector, afterNextRender, inject, signal } from '@angular/core';
import {
  FormField,
  FormRoot,
  type FieldTree,
  type TreeValidationResult,
  form,
  required,
} from '@angular/forms/signals';
import { NotificationStore } from '../../../core/notifications/notification-store';
import { AuthField } from '../../auth/ui/auth-field';
import { focusFirstInvalidField, strongPassword } from '../../auth/ui/auth-form-rules';
import { AccountSecurityFacade } from '../account-security.facade';
import type { SecurityFailure } from '../domain/security-failure';
import type { ChangePasswordRequest } from '../domain/security.gateway';
import { CollapsibleCard } from './collapsible-card';

const EMPTY_CHANGE: ChangePasswordRequest = {
  currentPassword: '',
  newPassword: '',
  revokeOtherSessions: false,
};

@Component({
  selector: 'app-password-section',
  host: { class: 'block' },
  imports: [FormRoot, FormField, AuthField, CollapsibleCard],
  template: `
    <app-collapsible-card
      [heading]="security.hasPassword() ? 'Changer mon mot de passe' : 'Définir un mot de passe'"
      [headingId]="security.hasPassword() ? 'change-password-title' : 'set-password-title'"
      [description]="
        security.hasPassword()
          ? 'Modifiez le mot de passe utilisé pour vous connecter.'
          : 'Aucun mot de passe : vous vous connectez par Google ou par lien.'
      "
      toggleLabel="Gérer le mot de passe"
      [(open)]="open"
    >
      @if (security.hasPassword()) {
        @if (changeFailure(); as message) {
          <p
            role="alert"
            class="rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm text-red-100"
          >
            {{ message }}
          </p>
        }
        <form [formRoot]="changeForm" class="max-w-md space-y-5">
          <app-auth-field
            [field]="changeForm.currentPassword"
            inputId="current-password"
            label="Mot de passe actuel"
            type="password"
            autocomplete="current-password"
          />
          <app-auth-field
            [field]="changeForm.newPassword"
            inputId="changed-password"
            label="Nouveau mot de passe"
            type="password"
            autocomplete="new-password"
          />
          <label class="flex items-center gap-2 text-sm text-zinc-200">
            <input
              type="checkbox"
              [formField]="changeForm.revokeOtherSessions"
              class="size-4 accent-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            />
            Déconnecter mes autres appareils
          </label>
          <button
            type="submit"
            [attr.aria-busy]="changeForm().submitting()"
            class="rounded-lg bg-red-600 px-4 py-2.5 font-bold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Changer le mot de passe
          </button>
        </form>
      } @else {
        <p class="text-sm text-zinc-300">
          Vous pourrez ensuite vous connecter avec votre email et ce mot de passe.
        </p>
        @if (setFailure(); as message) {
          <p
            role="alert"
            class="rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm text-red-100"
          >
            {{ message }}
          </p>
        }
        <form [formRoot]="setForm" class="max-w-md space-y-5">
          <app-auth-field
            [field]="setForm.newPassword"
            inputId="defined-password"
            label="Nouveau mot de passe"
            type="password"
            autocomplete="new-password"
          />
          <button
            type="submit"
            [attr.aria-busy]="setForm().submitting()"
            class="rounded-lg bg-red-600 px-4 py-2.5 font-bold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Définir le mot de passe
          </button>
        </form>
      }
    </app-collapsible-card>
  `,
})
export class PasswordSection {
  protected readonly security = inject(AccountSecurityFacade);
  private readonly notifications = inject(NotificationStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  protected readonly open = signal(false);
  protected readonly changeFailure = signal<string | null>(null);
  private readonly change = signal<ChangePasswordRequest>(EMPTY_CHANGE);
  protected readonly changeForm = form(
    this.change,
    (path) => {
      required(path.currentPassword, { message: 'Saisissez votre mot de passe actuel.' });
      strongPassword(path.newPassword);
    },
    {
      submission: {
        action: (tree) => this.changePassword(tree),
        onInvalid: focusFirstInvalidField,
      },
    },
  );

  protected readonly setFailure = signal<string | null>(null);
  private readonly definition = signal({ newPassword: '' });
  protected readonly setForm = form(
    this.definition,
    (path) => {
      strongPassword(path.newPassword);
    },
    { submission: { action: () => this.setPassword(), onInvalid: focusFirstInvalidField } },
  );

  private async changePassword(
    tree: FieldTree<ChangePasswordRequest>,
  ): Promise<TreeValidationResult> {
    this.changeFailure.set(null);
    const failure = await this.security.changePassword(this.change());
    if (failure === null) {
      this.change.set(EMPTY_CHANGE);
      tree().reset();
      this.notifications.notify({ kind: 'success', text: 'Votre mot de passe a été changé.' });
      return undefined;
    }
    if (failure.kind === 'wrong-current-password') {
      this.focusAfterRender('#current-password');
      return { kind: 'server', message: failure.message, fieldTree: tree.currentPassword };
    }
    this.changeFailure.set(messageOf(failure));
    return undefined;
  }

  /** L'erreur serveur n'est rendue qu'après la soumission : le focus suit au rendu suivant. */
  private focusAfterRender(selector: string): void {
    afterNextRender(
      () => {
        this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus();
      },
      { injector: this.injector },
    );
  }

  private async setPassword(): Promise<void> {
    this.setFailure.set(null);
    const failure = await this.security.setPassword(this.definition().newPassword);
    if (failure === null) {
      this.notifications.notify({ kind: 'success', text: 'Votre mot de passe a été défini.' });
    } else {
      this.setFailure.set(messageOf(failure));
    }
  }
}

function messageOf(failure: SecurityFailure): string | null {
  return failure.kind === 'reauth-required' ? null : failure.message;
}
