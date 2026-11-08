import { Component, computed, inject, signal } from '@angular/core';
import { NotificationStore } from '../../../core/notifications/notification-store';
import { AccountSecurityFacade } from '../account-security.facade';
import { deviceLabel } from '../domain/device-label';
import { formatLongDate } from '../domain/format-date';
import type { SecurityFailure } from '../domain/security-failure';

const OTHER_DEVICES = 'autres-appareils';

@Component({
  selector: 'app-sessions-section',
  host: { class: 'block' },
  template: `
    <section aria-labelledby="sessions-title" class="space-y-4">
      <h3 id="sessions-title" class="text-lg font-bold text-white">Appareils connectés</h3>
      @if (security.devicesUnavailable()) {
        <p
          role="alert"
          class="rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm text-red-100"
        >
          Impossible de charger vos appareils connectés.
        </p>
        <button
          type="button"
          (click)="security.reloadDevices()"
          [attr.aria-busy]="security.devicesRetrying()"
          class="rounded-md bg-zinc-800 px-4 py-2 text-sm font-semibold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Réessayer
        </button>
      } @else if (security.devicesLoaded()) {
        @if (failure(); as message) {
          <p
            role="alert"
            class="rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm text-red-100"
          >
            {{ message }}
          </p>
        }
        <ul class="divide-y divide-zinc-800 rounded-md border border-zinc-800">
          @for (row of rows(); track row.id; let index = $index) {
            <li class="flex items-center justify-between gap-4 p-3">
              <div class="min-w-0">
                <p [id]="'device-session-' + index" class="font-semibold text-white">
                  {{ row.label }}
                </p>
                <p class="text-sm text-zinc-300">Dernière activité : {{ row.lastActivity }}</p>
              </div>
              @if (row.current) {
                <p class="shrink-0 text-sm font-semibold text-zinc-100">Cet appareil</p>
              } @else {
                <button
                  type="button"
                  (click)="revoke(row.id)"
                  [attr.aria-busy]="pending() === row.id"
                  [attr.aria-describedby]="'device-session-' + index"
                  class="shrink-0 rounded-md bg-zinc-800 px-3 py-1.5 text-sm font-semibold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                  Déconnecter
                </button>
              }
            </li>
          }
        </ul>
        @if (hasOtherDevices()) {
          <button
            type="button"
            (click)="revokeOthers()"
            [attr.aria-busy]="pending() === OTHERS"
            class="rounded-md bg-red-600 px-4 py-2.5 font-bold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Déconnecter tous les autres appareils
          </button>
        }
      }
    </section>
  `,
})
export class SessionsSection {
  protected readonly security = inject(AccountSecurityFacade);
  private readonly notifications = inject(NotificationStore);

  protected readonly failure = signal<string | null>(null);
  protected readonly OTHERS = OTHER_DEVICES;
  /** Une seule révocation à la fois : un double clic renverrait un DELETE déjà traité (404). */
  protected readonly pending = signal<string | null>(null);
  protected readonly rows = computed(() =>
    this.security.deviceSessions().map((session) => ({
      id: session.id,
      current: session.current,
      label: deviceLabel(session.userAgent),
      lastActivity: formatLongDate(session.updatedAt),
    })),
  );
  protected readonly hasOtherDevices = computed(() => this.rows().some((row) => !row.current));

  protected revoke(sessionId: string): Promise<void> {
    return this.once(
      sessionId,
      () => this.security.revokeSession(sessionId),
      'L’appareil a été déconnecté.',
    );
  }

  protected revokeOthers(): Promise<void> {
    return this.once(
      OTHER_DEVICES,
      () => this.security.revokeOtherSessions(),
      'Vos autres appareils ont été déconnectés.',
    );
  }

  private async once(
    key: string,
    command: () => Promise<SecurityFailure | null>,
    success: string,
  ): Promise<void> {
    if (this.pending() !== null) return;
    this.pending.set(key);
    try {
      this.report(await command(), success);
    } finally {
      this.pending.set(null);
    }
  }

  private report(failure: SecurityFailure | null, success: string): void {
    if (failure === null) {
      this.failure.set(null);
      this.notifications.notify('info', success);
    } else {
      this.failure.set(failure.kind === 'reauth-required' ? null : failure.message);
    }
  }
}
