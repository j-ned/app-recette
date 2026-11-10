import { Component, computed, inject, signal } from '@angular/core';
import { type FieldTree, FormRoot, form, validate } from '@angular/forms/signals';
import { firstValueFrom } from 'rxjs';
import { toAppError } from '../../../core/http/http-problem';
import { NotificationStore } from '../../../core/notifications/notification-store';
import { SessionStore } from '../../auth/session.store';
import { AuthField } from '../../auth/ui/auth-field';
import { emailAddress, focusFirstInvalidField } from '../../auth/ui/auth-form-rules';
import { AccountGateway } from '../domain/account.gateway';
import { refusalMessage } from '../domain/security-failure';
import { CollapsibleCard } from './collapsible-card';

interface EmailChange {
  readonly newEmail: string;
}

const EMPTY_CHANGE: EmailChange = { newEmail: '' };

@Component({
  selector: 'app-email-section',
  host: { class: 'block' },
  imports: [FormRoot, AuthField, CollapsibleCard],
  template: `
    <app-collapsible-card
      heading="Adresse email"
      headingId="email-change-title"
      description="L’adresse où vous recevez vos liens de connexion."
      toggleLabel="Gérer l’adresse email"
      [(open)]="open"
    >
      <dl class="text-sm">
        <dt class="text-zinc-400">Adresse actuelle</dt>
        <dd class="text-white">{{ currentEmail() }}</dd>
      </dl>
      @if (failure(); as message) {
        <p
          role="alert"
          class="rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm text-red-100"
        >
          {{ message }}
        </p>
      }
      <form [formRoot]="changeForm" class="space-y-5">
        <app-auth-field
          [field]="changeForm.newEmail"
          inputId="new-email"
          label="Nouvelle adresse email"
          type="email"
          autocomplete="email"
        />
        <button
          type="submit"
          [attr.aria-busy]="changeForm().submitting()"
          class="rounded-md bg-red-600 px-4 py-2.5 font-bold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Changer d’adresse email
        </button>
      </form>
    </app-collapsible-card>
  `,
})
export class EmailSection {
  private readonly session = inject(SessionStore);
  private readonly gateway = inject(AccountGateway);
  private readonly notifications = inject(NotificationStore);

  protected readonly currentEmail = computed(() => this.session.user()?.email ?? '');
  protected readonly open = signal(false);
  protected readonly failure = signal<string | null>(null);
  private readonly change = signal<EmailChange>(EMPTY_CHANGE);
  protected readonly changeForm = form(
    this.change,
    (path) => {
      emailAddress(path.newEmail);
      // Better Auth compare les adresses en minuscules : la même en autre casse serait refusée.
      validate(path.newEmail, ({ value }) =>
        value().toLowerCase() === this.currentEmail().toLowerCase()
          ? {
              kind: 'same-email',
              message: 'Saisissez une adresse différente de votre adresse actuelle.',
            }
          : undefined,
      );
    },
    {
      submission: {
        action: (tree) => this.requestChange(tree),
        onInvalid: focusFirstInvalidField,
      },
    },
  );

  private async requestChange(tree: FieldTree<EmailChange>): Promise<void> {
    this.failure.set(null);
    try {
      await firstValueFrom(this.gateway.changeEmail(this.change().newEmail), {
        defaultValue: undefined,
      });
    } catch (cause) {
      this.failure.set(refusalMessage(toAppError(cause)));
      return;
    }
    this.change.set(EMPTY_CHANGE);
    tree().reset();
    this.notifications.notify({
      kind: 'info',
      text: 'Un lien de confirmation a été envoyé à votre adresse actuelle.',
    });
  }
}
