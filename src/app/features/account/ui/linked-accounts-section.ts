import { Component, inject, input, linkedSignal, signal } from '@angular/core';
import { NotificationStore } from '../../../core/notifications/notification-store';
import { AccountSecurityFacade } from '../account-security.facade';
import { type SecurityFailure, returnErrorMessage } from '../domain/security-failure';

const LINK_GOOGLE = 'lier-google';

@Component({
  selector: 'app-linked-accounts-section',
  host: { class: 'block' },
  template: `
    <section aria-labelledby="login-methods-title" class="space-y-4">
      <h3 id="login-methods-title" class="text-lg font-bold text-white">Méthodes de connexion</h3>
      @if (failure(); as message) {
        <p
          role="alert"
          class="rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm text-red-100"
        >
          {{ message }}
        </p>
      }
      <ul class="divide-y divide-zinc-800 rounded-md border border-zinc-800">
        @for (method of security.loginMethods(); track method.kind) {
          <li class="flex items-center justify-between gap-4 p-3">
            <div class="min-w-0">
              <p [id]="'login-method-' + method.kind" class="font-semibold text-white">
                {{ method.label }}
              </p>
              @if (method.kind === 'magic-link') {
                <p class="text-sm text-zinc-300">
                  Un lien envoyé à votre adresse email, toujours disponible.
                </p>
              }
            </div>
            @if (method.unlinkId; as accountId) {
              <button
                type="button"
                (click)="unlink(accountId)"
                [attr.aria-busy]="pending() === accountId"
                [attr.aria-describedby]="'login-method-' + method.kind"
                class="shrink-0 rounded-md bg-zinc-800 px-3 py-1.5 text-sm font-semibold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                Délier
              </button>
            }
          </li>
        }
      </ul>
      @if (!security.isLinkedToGoogle()) {
        <button
          type="button"
          (click)="linkGoogle()"
          [attr.aria-busy]="pending() === LINK_GOOGLE"
          class="rounded-md bg-zinc-800 px-4 py-2.5 font-bold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Lier Google
        </button>
      }
    </section>
  `,
})
export class LinkedAccountsSection {
  protected readonly security = inject(AccountSecurityFacade);
  private readonly notifications = inject(NotificationStore);

  readonly returnError = input<string>();

  protected readonly LINK_GOOGLE = LINK_GOOGLE;
  protected readonly failure = linkedSignal<string | null>(() => {
    const code = this.returnError();
    return code === undefined ? null : returnErrorMessage(code);
  });
  /** Une seule commande à la fois : un double clic redemanderait une liaison ou une déliaison déjà en cours. */
  protected readonly pending = signal<string | null>(null);

  protected async linkGoogle(): Promise<void> {
    if (this.pending() !== null) return;
    this.pending.set(LINK_GOOGLE);
    this.failure.set(null);
    const failure = await this.security.linkGoogle();
    // Le navigateur quitte la page : le bouton reste occupé pour ignorer les clics d'ici là.
    if (failure === null) return;
    this.pending.set(null);
    this.report(failure);
  }

  protected async unlink(accountId: string): Promise<void> {
    if (this.pending() !== null) return;
    this.pending.set(accountId);
    try {
      const failure = await this.security.unlink(accountId);
      if (failure === null) {
        this.failure.set(null);
        this.notifications.notify('info', 'La méthode de connexion a été déliée.');
      } else {
        this.report(failure);
      }
    } finally {
      this.pending.set(null);
    }
  }

  private report(failure: SecurityFailure): void {
    this.failure.set(failure.kind === 'reauth-required' ? null : failure.message);
  }
}
