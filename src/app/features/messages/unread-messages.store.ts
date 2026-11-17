import { DOCUMENT, Injectable, computed, effect, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { UnreadCount } from '../../core/models/unread-messages.model';
import { Clock } from '../../core/time/clock';
import { SessionStore } from '../auth/session.store';
import { UnreadMessagesGateway } from './domain/unread-messages.gateway';
import { unreadBadge } from './domain/unread-badge';

const PERIODIC_READ_MS = 600_000;
const TAB_RETURN_MIN_GAP_MS = 60_000;

@Injectable({ providedIn: 'root' })
export class UnreadMessagesStore {
  private readonly gateway = inject(UnreadMessagesGateway);
  private readonly session = inject(SessionStore);
  private readonly clock = inject(Clock);
  private readonly document = inject(DOCUMENT);
  private readonly current = signal<UnreadCount | null>(null);
  private inFlight: Promise<void> | null = null;
  private lastAttemptMs = -Infinity;

  readonly count = this.current.asReadonly();
  readonly badge = computed(() => unreadBadge(this.current()));

  private readonly followSession = effect((onCleanup) => {
    if (!this.session.isAuthenticated()) {
      this.current.set(null);
      return;
    }
    void this.refresh();
    const periodicRead = setInterval(() => {
      if (this.tabVisible()) void this.refresh();
    }, PERIODIC_READ_MS);
    const onTabReturn = (): void => {
      if (!this.tabVisible()) return;
      if (this.clock.now() - this.lastAttemptMs >= TAB_RETURN_MIN_GAP_MS) void this.refresh();
    };
    this.document.addEventListener('visibilitychange', onTabReturn);
    onCleanup(() => {
      clearInterval(periodicRead);
      this.document.removeEventListener('visibilitychange', onTabReturn);
    });
  });

  refresh(): Promise<void> {
    this.inFlight ??= this.read().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  accept(count: UnreadCount): void {
    this.current.set(count);
  }

  private async read(): Promise<void> {
    this.lastAttemptMs = this.clock.now();
    try {
      const count = await firstValueFrom(this.gateway.count());
      if (this.session.isAuthenticated()) this.current.set(count);
    } catch {
      // Lecture de fond : la valeur affichée reste, la relecture suivante la rattrape.
    }
  }

  private tabVisible(): boolean {
    return this.document.visibilityState === 'visible';
  }
}
