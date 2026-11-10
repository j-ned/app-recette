import { Component, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { toAppError } from '../../../core/http/http-problem';
import { NotificationStore } from '../../../core/notifications/notification-store';
import { signInFailureMessage } from '../../auth/domain/sign-in-failure';
import { AuthGateway } from '../../auth/domain/auth.gateway';
import { BrowserLocation } from '../../auth/infra/browser-location';
import { SessionStore } from '../../auth/session.store';
import { AccountSecurityFacade } from '../account-security.facade';
import { FocusOnArrival } from './focus-on-arrival';

// Un échec renvoyé vers /connexion serait rebondi par requireAnonymous : on revient ici.
const RETURN_URL = '/compte/securite';

@Component({
  selector: 'app-reauth-panel',
  imports: [FocusOnArrival],
  template: `
    <section
      aria-labelledby="reauth-title"
      class="space-y-4 rounded-md border border-amber-500/60 bg-amber-950/40 p-4"
    >
      <h3
        id="reauth-title"
        appFocusOnArrival
        class="text-lg font-bold text-white focus:outline-none"
      >
        Confirmez votre identité
      </h3>
      <p class="text-sm text-zinc-200">
        Pour des raisons de sécurité, reconnectez-vous avant de continuer.
      </p>
      @if (failureMessage(); as message) {
        <p role="alert" class="text-sm text-red-200">{{ message }}</p>
      }
      <div class="flex flex-wrap gap-3">
        <button
          type="button"
          (click)="sendSignInLink()"
          [attr.aria-busy]="busy() === 'link'"
          class="rounded-md bg-red-600 px-4 py-2.5 font-bold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Recevoir un lien de connexion
        </button>
        @if (security.isLinkedToGoogle()) {
          <button
            type="button"
            (click)="continueWithGoogle()"
            [attr.aria-busy]="busy() === 'google'"
            class="rounded-md bg-zinc-800 px-4 py-2.5 font-bold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Continuer avec Google
          </button>
        }
      </div>
    </section>
  `,
})
export class ReauthPanel {
  protected readonly security = inject(AccountSecurityFacade);
  private readonly gateway = inject(AuthGateway);
  private readonly session = inject(SessionStore);
  private readonly location = inject(BrowserLocation);
  private readonly notifications = inject(NotificationStore);

  protected readonly busy = signal<'link' | 'google' | null>(null);
  protected readonly failureMessage = signal<string | null>(null);

  protected async sendSignInLink(): Promise<void> {
    const email = this.session.user()?.email;
    if (email === undefined || this.busy() !== null) return;
    this.busy.set('link');
    this.failureMessage.set(null);
    try {
      await firstValueFrom(
        this.gateway.requestMagicLink({
          email,
          callbackURL: RETURN_URL,
          errorCallbackURL: RETURN_URL,
        }),
        { defaultValue: undefined },
      );
      this.notifications.notify({
        kind: 'info',
        text: `Un lien de connexion a été envoyé à ${email}.`,
      });
    } catch (cause) {
      this.failureMessage.set(
        signInFailureMessage({ source: 'magic-link', error: toAppError(cause) }),
      );
    } finally {
      this.busy.set(null);
    }
  }

  protected async continueWithGoogle(): Promise<void> {
    if (this.busy() !== null) return;
    this.busy.set('google');
    this.failureMessage.set(null);
    try {
      this.location.assign(
        await firstValueFrom(
          this.gateway.googleSignInUrl({ callbackURL: RETURN_URL, errorCallbackURL: RETURN_URL }),
        ),
      );
    } catch (cause) {
      this.busy.set(null);
      this.failureMessage.set(signInFailureMessage({ source: 'google', error: toAppError(cause) }));
    }
  }
}
