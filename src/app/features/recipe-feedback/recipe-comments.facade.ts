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
import { ConfirmationFacade } from '../../core/dialogs/confirmation.facade';
import { failureNotice } from '../../core/http/failure-message';
import { toAppError } from '../../core/http/http-problem';
import type {
  CommentPage,
  CreateCommentInput,
  RecipeComment,
} from '../../core/models/recipe-comment.model';
import { NotificationStore } from '../../core/notifications/notification-store';
import { Clock } from '../../core/time/clock';
import { SessionStore } from '../auth/session.store';
import type { CommentChange } from './domain/comment-change';
import { type CommentRow, toCommentRow } from './domain/comment-row';
import { commentDeletionRequest } from './domain/comment-deletion';
import { CommentsGateway } from './domain/comments.gateway';

export type CommentsReadState = 'loading' | 'failed' | 'ready';

/** `gone` : le commentaire n'existe plus côté serveur, sa ligne a été retirée. */
type CommentEditOutcome = 'saved' | 'gone' | 'failed';

export class RecipeCommentsFacade {
  private readonly gateway = inject(CommentsGateway);
  private readonly session = inject(SessionStore);
  private readonly notifications = inject(NotificationStore);
  private readonly clock = inject(Clock);
  private readonly confirmations = inject(ConfirmationFacade);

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

  /** `true` quand le commentaire est publié, en tête de liste. */
  async publish(input: CreateCommentInput): Promise<boolean> {
    const recipeId = this.recipeId();
    try {
      const created = await firstValueFrom(this.gateway.create(recipeId, input));
      if (this.recipeId() === recipeId) this.loaded.update((shown) => [created, ...shown]);
      this.notifications.notify({ kind: 'success', text: 'Commentaire publié.' });
      return true;
    } catch (cause) {
      this.notifications.notify(failureNotice(cause));
      return false;
    }
  }

  async edit(commentId: string, input: CreateCommentInput): Promise<CommentEditOutcome> {
    try {
      const updated = await firstValueFrom(this.gateway.update(commentId, input));
      this.replace(updated);
      this.notifications.notify({ kind: 'success', text: 'Commentaire modifié.' });
      return 'saved';
    } catch (cause) {
      return this.writeFailed(commentId, cause);
    }
  }

  /** `true` quand la ligne a quitté la liste (supprimée, ou déjà absente côté serveur). */
  async remove(commentId: string): Promise<boolean> {
    const comment = this.loaded().find((shown) => shown.id === commentId);
    if (!comment || !(await this.confirmations.ask(commentDeletionRequest(comment)))) {
      return false;
    }
    try {
      await firstValueFrom(this.gateway.remove(commentId), { defaultValue: undefined });
      this.drop(commentId);
      this.notifications.notify({ kind: 'success', text: 'Commentaire supprimé.' });
      return true;
    } catch (cause) {
      return this.writeFailed(commentId, cause) === 'gone';
    }
  }

  apply(change: CommentChange): void {
    if (change.kind === 'removed') {
      this.drop(change.id);
      return;
    }
    this.replace(change.comment);
  }

  // Le message générique d'un 404 parlerait d'une recette introuvable : on nomme le commentaire.
  private writeFailed(commentId: string, cause: unknown): CommentEditOutcome {
    if (toAppError(cause).kind !== 'not-found') {
      this.notifications.notify(failureNotice(cause));
      return 'failed';
    }
    this.drop(commentId);
    this.notifications.notify({ kind: 'warning', text: 'Ce commentaire n’existe plus.' });
    return 'gone';
  }

  private replace(updated: RecipeComment): void {
    this.loaded.update((shown) =>
      shown.map((comment) => (comment.id === updated.id ? updated : comment)),
    );
  }

  private drop(commentId: string): void {
    this.loaded.update((shown) => shown.filter((comment) => comment.id !== commentId));
  }
}
