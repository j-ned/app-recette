import { Component, inject, input, linkedSignal } from '@angular/core';
import { AccountSecurityFacade } from '../account-security.facade';
import { returnErrorMessage } from '../domain/security-failure';
import { DeleteAccountSection } from './delete-account-section';
import { EmailSection } from './email-section';
import { FocusOnArrival } from './focus-on-arrival';
import { LinkedAccountsSection } from './linked-accounts-section';
import { PasswordSection } from './password-section';
import { ReauthPanel } from './reauth-panel';
import { SecuritySummary } from './security-summary';
import { SessionsSection } from './sessions-section';
import { TwoFactorSection } from './two-factor-section';

@Component({
  selector: 'app-security-page',
  imports: [
    DeleteAccountSection,
    EmailSection,
    FocusOnArrival,
    LinkedAccountsSection,
    PasswordSection,
    ReauthPanel,
    SecuritySummary,
    SessionsSection,
    TwoFactorSection,
  ],
  providers: [AccountSecurityFacade],
  template: `
    <section aria-labelledby="security-title" class="space-y-6">
      <h2
        id="security-title"
        appFocusOnArrival
        class="text-xl font-bold text-white focus:outline-none"
      >
        Sécurité
      </h2>
      @if (returnMessage(); as message) {
        <p
          role="alert"
          class="rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm text-red-100"
        >
          {{ message }}
        </p>
      }
      @if (security.reauthRequired()) {
        <app-reauth-panel />
      }
      @if (security.methodsUnavailable()) {
        <p
          role="alert"
          class="rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm text-red-100"
        >
          Impossible de charger vos méthodes de connexion.
        </p>
        <button
          type="button"
          (click)="security.reloadMethods()"
          [attr.aria-busy]="security.methodsRetrying()"
          class="rounded-lg bg-zinc-800 px-4 py-2 text-sm font-semibold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Réessayer
        </button>
      } @else if (security.methodsLoaded()) {
        <app-security-summary class="pb-2" />
        <app-password-section />
        <app-linked-accounts-section (acted)="returnMessage.set(null)" />
        <app-two-factor-section />
      }
      <app-email-section />
      <app-sessions-section />
      @if (security.methodsLoaded()) {
        <app-delete-account-section class="pt-4" />
      }
    </section>
  `,
})
export default class SecurityPage {
  protected readonly security = inject(AccountSecurityFacade);
  /** Code `?error=` posé par le retour de Google ou d'un lien reçu par email. */
  readonly error = input<string>();
  protected readonly returnMessage = linkedSignal(() => {
    const code = this.error();
    return code === undefined ? null : returnErrorMessage(code);
  });
}
