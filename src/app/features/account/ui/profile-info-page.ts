import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { FormRoot, form, validateStandardSchema } from '@angular/forms/signals';
import { firstValueFrom } from 'rxjs';
import { toAppError } from '../../../core/http/http-problem';
import { UserNameSchema } from '../../../core/models/user-name.model';
import { NotificationStore } from '../../../core/notifications/notification-store';
import { SessionStore } from '../../auth/session.store';
import { AuthField } from '../../auth/ui/auth-field';
import { focusFirstInvalidField } from '../../auth/ui/auth-form-rules';
import { AccountGateway } from '../domain/account.gateway';
import { formatLongDate } from '../domain/format-date';
import { refusalMessage } from '../domain/security-failure';
import { AvatarSection } from './avatar-section';
import { FocusOnArrival } from './focus-on-arrival';

@Component({
  selector: 'app-profile-info-page',
  imports: [FormRoot, AuthField, FocusOnArrival, AvatarSection],
  template: `
    <section aria-labelledby="profile-info-title" class="space-y-6">
      <h2
        id="profile-info-title"
        appFocusOnArrival
        class="text-xl font-bold text-white focus:outline-none"
      >
        Informations
      </h2>

      <div class="space-y-6 rounded-2xl border border-white/10 bg-zinc-900/60 p-5 sm:p-6">
        <app-avatar-section />

        @if (session.user(); as user) {
          <dl class="grid gap-4 border-b border-white/10 pb-6 text-sm sm:grid-cols-2">
            <div class="min-w-0">
              <dt class="text-xs font-medium text-zinc-400">Email</dt>
              <dd class="mt-1 truncate font-semibold text-white">{{ user.email }}</dd>
            </div>
            <div>
              <dt class="text-xs font-medium text-zinc-400">Inscription</dt>
              <dd class="mt-1 font-semibold text-white">{{ memberSince() }}</dd>
            </div>
          </dl>
        }

        @if (failureMessage(); as message) {
          <p
            role="alert"
            class="rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm text-red-100"
          >
            {{ message }}
          </p>
        }

        <form [formRoot]="nameForm" class="max-w-md space-y-5">
          <app-auth-field
            [field]="nameForm.name"
            inputId="account-name"
            label="Nom"
            type="text"
            autocomplete="name"
          />
          <button
            type="submit"
            [attr.aria-busy]="nameForm().submitting()"
            class="rounded-lg bg-red-600 px-4 py-2.5 font-bold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Enregistrer
          </button>
        </form>
      </div>
    </section>
  `,
})
export default class ProfileInfoPage {
  protected readonly session = inject(SessionStore);
  private readonly gateway = inject(AccountGateway);
  private readonly notifications = inject(NotificationStore);

  protected readonly memberSince = computed(() => {
    const user = this.session.user();
    return user === null ? '' : formatLongDate(user.createdAt);
  });

  protected readonly failureMessage = signal<string | null>(null);

  private readonly profile = linkedSignal(() => ({ name: this.session.user()?.name ?? '' }));
  protected readonly nameForm = form(
    this.profile,
    (path) => {
      validateStandardSchema(path.name, UserNameSchema);
    },
    { submission: { action: () => this.saveName(), onInvalid: focusFirstInvalidField } },
  );

  private async saveName(): Promise<void> {
    this.failureMessage.set(null);
    try {
      await firstValueFrom(this.gateway.updateName(this.profile().name), {
        defaultValue: undefined,
      });
    } catch (cause) {
      this.failureMessage.set(refusalMessage(toAppError(cause)));
      return;
    }
    await this.session.refresh();
    this.notifications.notify({ kind: 'success', text: 'Votre nom a été mis à jour.' });
  }
}
