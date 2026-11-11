import {
  type ResourceRef,
  type Signal,
  type WritableSignal,
  computed,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { failureNotice } from '../../core/http/failure-message';
import type { CommentPage, RecipeComment } from '../../core/models/recipe-comment.model';
import { NotificationStore } from '../../core/notifications/notification-store';
import { Clock } from '../../core/time/clock';
import { SessionStore } from '../auth/session.store';
import { type CommentRow, toCommentRow } from './domain/comment-row';
import { CommentsGateway } from './domain/comments.gateway';

export type CommentsReadState = 'loading' | 'failed' | 'ready';

export class RecipeCommentsFacade {
  private readonly gateway = inject(CommentsGateway);
  private readonly session = inject(SessionStore);
  private readonly notifications = inject(NotificationStore);
  private readonly clock = inject(Clock);

  private readonly recipeId: Signal<string>;
  private readonly firstPage: ResourceRef<CommentPage | undefined>;
  private readonly loaded: WritableSignal<readonly RecipeComment[]>;
  private readonly cursor: WritableSignal<string | null>;
  private readonly loadingMore = signal(false);

  readonly rows: Signal<readonly CommentRow[]>;
  readonly hasMore: Signal<boolean>;
  readonly busy: Signal<boolean>;
  readonly readState: Signal<CommentsReadState>;

  constructor(recipeId: Signal<string>) {
    this.recipeId = recipeId;
    // Les droits de chaque commentaire dépendent du lecteur : changer de session relit la première page.
    this.firstPage = rxResource({
      params: () =>
        this.session.state().status === 'loading'
          ? undefined
          : { recipeId: recipeId(), viewer: this.session.viewerKey() },
      stream: ({ params }) => this.gateway.page(params.recipeId, null),
    });
    const firstPage = this.firstPage;
    this.loaded = linkedSignal(() => (firstPage.hasValue() ? firstPage.value().items : []));
    this.cursor = linkedSignal(() => (firstPage.hasValue() ? firstPage.value().nextCursor : null));
    this.rows = computed(() => {
      const now = this.clock.now();
      return this.loaded().map((comment) => toCommentRow(comment, now));
    });
    this.hasMore = computed(() => this.cursor() !== null);
    this.busy = computed(() => firstPage.isLoading() || this.loadingMore());
    this.readState = computed(() => {
      if (firstPage.error() !== undefined) return 'failed';
      return firstPage.hasValue() ? 'ready' : 'loading';
    });
  }

  retry(): void {
    this.firstPage.reload();
  }

  /** `true` quand des commentaires ont été ajoutés à la fin de la liste. */
  async loadMore(): Promise<boolean> {
    const recipeId = this.recipeId();
    const cursor = this.cursor();
    if (cursor === null || this.loadingMore()) return false;
    this.loadingMore.set(true);
    try {
      const page = await firstValueFrom(this.gateway.page(recipeId, cursor));
      if (this.recipeId() !== recipeId || this.cursor() !== cursor) return false;
      this.loaded.update((shown) => [...shown, ...page.items]);
      this.cursor.set(page.nextCursor);
      return page.items.length > 0;
    } catch (cause) {
      if (this.recipeId() === recipeId) this.notifications.notify(failureNotice(cause));
      return false;
    } finally {
      this.loadingMore.set(false);
    }
  }
}
