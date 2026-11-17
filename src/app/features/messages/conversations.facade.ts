import { Injectable, computed, inject, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { failureNotice } from '../../core/http/failure-message';
import { NotificationStore } from '../../core/notifications/notification-store';
import { Clock } from '../../core/time/clock';
import { mergeConversationPages, toConversationRow } from './domain/conversation-row';
import { MessagesGateway } from './domain/messages.gateway';

type ConversationsState = 'loading' | 'failed' | 'empty' | 'ready';

@Injectable()
export class ConversationsFacade {
  private readonly gateway = inject(MessagesGateway);
  private readonly notifications = inject(NotificationStore);
  private readonly clock = inject(Clock);

  private readonly firstPage = rxResource({ stream: () => this.gateway.list(null) });
  private readonly loaded = linkedSignal(() =>
    this.firstPage.hasValue() ? this.firstPage.value().items : [],
  );
  private readonly cursor = linkedSignal(() =>
    this.firstPage.hasValue() ? this.firstPage.value().nextCursor : null,
  );
  private readonly loadingMore = signal(false);

  readonly rows = computed(() => {
    const nowMs = this.clock.now();
    return this.loaded().map((summary) => toConversationRow(summary, nowMs));
  });
  readonly hasMore = computed(() => this.cursor() !== null);
  readonly state = computed<ConversationsState>(() => {
    if (this.firstPage.error() !== undefined) return 'failed';
    if (!this.firstPage.hasValue()) return 'loading';
    return this.loaded().length === 0 ? 'empty' : 'ready';
  });

  retry(): void {
    this.firstPage.reload();
  }

  /** `true` quand des conversations ont été ajoutées à la fin de la liste. */
  async loadMore(): Promise<boolean> {
    const cursor = this.cursor();
    if (cursor === null || this.loadingMore()) return false;
    this.loadingMore.set(true);
    try {
      const page = await firstValueFrom(this.gateway.list(cursor));
      if (this.cursor() !== cursor) return false;
      const shownBefore = this.loaded().length;
      this.loaded.update((shown) => mergeConversationPages(shown, page.items));
      this.cursor.set(page.nextCursor);
      return this.loaded().length > shownBefore;
    } catch (cause) {
      this.notifications.notify(failureNotice(cause));
      return false;
    } finally {
      this.loadingMore.set(false);
    }
  }
}
