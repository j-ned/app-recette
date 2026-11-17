import { Injectable, PendingTasks, computed, inject, linkedSignal, signal } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { firstValueFrom, map, tap } from 'rxjs';
import { ConfirmationFacade } from '../../core/dialogs/confirmation.facade';
import { failureNotice } from '../../core/http/failure-message';
import { toAppError } from '../../core/http/http-problem';
import type { SendMessageInput, ThreadPage } from '../../core/models/message.model';
import { NotificationStore } from '../../core/notifications/notification-store';
import { RecipeService } from '../../core/services/recipe.service';
import { Clock } from '../../core/time/clock';
import {
  chronological,
  citedRecipes,
  threadOf,
  toMessageRow,
  withOlderPage,
  withSent,
  withoutMessage,
} from './domain/message-thread';
import { messageDeletionRequest } from './domain/message-confirmations';
import { MessagesGateway } from './domain/messages.gateway';
import type { SendOutcome } from './domain/send-outcome';
import {
  MESSAGE_NOTICES,
  isReadOnlyRefusal,
  isRecipeRefusal,
  messageFailureNotice,
} from './messages-notices';
import { UnreadMessagesStore } from './unread-messages.store';

const isNotFound = (cause: unknown): boolean => toAppError(cause).kind === 'not-found';

@Injectable()
export class ConversationFacade {
  private readonly gateway = inject(MessagesGateway);
  private readonly notifications = inject(NotificationStore);
  private readonly confirmations = inject(ConfirmationFacade);
  private readonly unread = inject(UnreadMessagesStore);
  private readonly clock = inject(Clock);
  private readonly pendingTasks = inject(PendingTasks);
  private readonly recipes = inject(RecipeService);

  private readonly id = toSignal(
    inject(ActivatedRoute).paramMap.pipe(map((params) => params.get('id') ?? '')),
    { requireSync: true },
  );
  private readonly firstPage = rxResource({
    params: () => this.id(),
    stream: ({ params }) =>
      this.gateway.thread(params, null).pipe(tap((page) => void this.markRead(params, page))),
  });
  private readonly thread = linkedSignal(() =>
    this.firstPage.hasValue() ? threadOf(this.firstPage.value()) : null,
  );
  private readonly conversation = linkedSignal(() =>
    this.firstPage.hasValue() ? this.firstPage.value().conversation : null,
  );
  private readonly vanished = linkedSignal({ source: this.id, computation: () => false });
  private readonly loadingOlder = signal(false);
  private readonly sending = signal(false);
  private readonly removing = signal(false);

  readonly header = this.conversation.asReadonly();
  readonly rows = computed(() => {
    const thread = this.thread();
    const conversation = this.conversation();
    if (thread === null || conversation === null) return [];
    const nowMs = this.clock.now();
    const recipes = citedRecipes(thread);
    return chronological(thread).map((message) =>
      toMessageRow(message, conversation.correspondentName, nowMs, recipes),
    );
  });
  readonly hasOlder = computed(() => (this.thread()?.nextCursor ?? null) !== null);
  readonly notFound = computed(() => {
    const error = this.firstPage.error();
    return this.vanished() || (error !== undefined && isNotFound(error));
  });
  readonly readFailed = computed(() => this.firstPage.error() !== undefined && !this.notFound());

  retry(): void {
    this.firstPage.reload();
  }

  /** `true` quand des messages plus anciens ont été ajoutés en tête du fil. */
  async loadOlder(): Promise<boolean> {
    const id = this.id();
    const cursor = this.thread()?.nextCursor ?? null;
    if (cursor === null || this.loadingOlder()) return false;
    this.loadingOlder.set(true);
    try {
      const page = await firstValueFrom(this.gateway.thread(id, cursor));
      const thread = this.thread();
      if (this.id() !== id || thread?.nextCursor !== cursor) return false;
      const shownBefore = chronological(thread).length;
      const next = withOlderPage(thread, page);
      this.thread.set(next);
      return chronological(next).length > shownBefore;
    } catch (cause) {
      this.notifications.notify(failureNotice(cause));
      return false;
    } finally {
      this.loadingOlder.set(false);
    }
  }

  openCitedRecipe(recipeId: string): void {
    const thread = this.thread();
    const recipe =
      thread === null ? undefined : citedRecipes(thread).find(({ id }) => id === recipeId);
    if (recipe !== undefined) this.recipes.openRecipeDetail(recipe);
  }

  async send(input: SendMessageInput): Promise<SendOutcome> {
    const id = this.id();
    if (this.sending()) return 'failed';
    this.sending.set(true);
    const release = this.pendingTasks.add();
    try {
      const sent = await firstValueFrom(this.gateway.send(id, input));
      this.thread.update((thread) => (thread === null ? null : withSent(thread, sent)));
      return 'sent';
    } catch (cause) {
      return this.refuse(cause);
    } finally {
      release();
      this.sending.set(false);
    }
  }

  /**
   * `true` quand le message a été retiré du fil. Confirmation comprise, une suppression en cours
   * ignore les suivantes.
   */
  async remove(messageId: string): Promise<boolean> {
    if (this.removing()) return false;
    this.removing.set(true);
    try {
      const confirmed = await this.confirmations.ask(messageDeletionRequest());
      return confirmed && (await this.deleteMessage(this.id(), messageId));
    } finally {
      this.removing.set(false);
    }
  }

  // Ouverte après la confirmation : l'attente d'une réponse humaine ne rend pas l'application instable.
  private async deleteMessage(id: string, messageId: string): Promise<boolean> {
    const release = this.pendingTasks.add();
    try {
      await firstValueFrom(this.gateway.remove(id, messageId), { defaultValue: undefined });
      this.thread.update((thread) => (thread === null ? null : withoutMessage(thread, messageId)));
      this.notifications.notify(MESSAGE_NOTICES.removed);
      return true;
    } catch (cause) {
      this.refuseRemoval(cause);
      return false;
    } finally {
      release();
    }
  }

  private refuse(cause: unknown): SendOutcome {
    if (isRecipeRefusal(cause)) return 'recipe-unavailable';
    if (isNotFound(cause)) {
      this.vanished.set(true);
      return 'failed';
    }
    const readOnly = isReadOnlyRefusal(cause);
    if (readOnly) {
      this.conversation.update((header) =>
        header === null ? null : { ...header, canWrite: false },
      );
    }
    this.notifications.notify(messageFailureNotice(cause));
    return readOnly ? 'read-only' : 'failed';
  }

  private refuseRemoval(cause: unknown): void {
    if (!isNotFound(cause)) {
      this.notifications.notify(messageFailureNotice(cause));
      return;
    }
    this.notifications.notify(MESSAGE_NOTICES.messageGone);
    this.firstPage.reload();
  }

  private async markRead(id: string, page: ThreadPage): Promise<void> {
    const latestReceived = page.items.find((message) => !message.fromViewer);
    if (latestReceived === undefined) return;
    try {
      this.unread.accept(await firstValueFrom(this.gateway.markRead(id, latestReceived.sentAt)));
    } catch {
      // La pastille garde sa valeur : la relecture périodique des non-lus la recale.
    }
  }
}
