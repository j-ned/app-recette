import {
  Component,
  Injector,
  afterNextRender,
  inject,
  input,
  output,
  viewChildren,
} from '@angular/core';
import type { CreateCommentInput } from '../../../core/models/recipe-comment.model';
import type { CommentChange } from '../domain/comment-change';
import type { CommentRow } from '../domain/comment-row';
import type { CommentsReadState } from '../recipe-comments.facade';
import { CommentItem } from './comment-item';

@Component({
  selector: 'app-comment-list',
  imports: [CommentItem],
  host: { class: 'block space-y-4' },
  template: `
    @switch (state()) {
      @case ('failed') {
        <div class="space-y-2">
          <p class="text-sm text-zinc-300">Les commentaires n’ont pas pu être chargés.</p>
          <button type="button" (click)="retry.emit()" [class]="buttonClass">Réessayer</button>
        </div>
      }
      @case ('ready') {
        @if (comments().length === 0) {
          <p class="text-sm text-zinc-400">
            Aucun avis pour l’instant. Soyez la première personne à donner le vôtre.
          </p>
        }
      }
    }
    @if (comments().length > 0) {
      <ul role="list" class="space-y-3" [attr.aria-busy]="busy()">
        @for (comment of comments(); track comment.id) {
          <li>
            <app-comment-item
              [comment]="comment"
              [edit]="edit()"
              [remove]="remove()"
              [moderator]="moderator()"
              [moderated]="moderated()"
            />
          </li>
        }
      </ul>
    }
    @if (hasMore()) {
      <button type="button" (click)="more()" [class]="buttonClass">Voir plus</button>
    }
  `,
})
export class CommentList {
  readonly comments = input.required<readonly CommentRow[]>();
  readonly state = input.required<CommentsReadState>();
  readonly hasMore = input.required<boolean>();
  readonly busy = input.required<boolean>();
  readonly loadMore = input.required<() => Promise<boolean>>();
  readonly edit =
    input.required<(commentId: string, input: CreateCommentInput) => Promise<boolean>>();
  readonly remove = input.required<(commentId: string) => Promise<void>>();
  readonly moderator = input.required<boolean>();
  readonly moderated = input.required<(change: CommentChange) => void>();
  readonly retry = output();

  private readonly items = viewChildren(CommentItem);
  private readonly injector = inject(Injector);

  protected readonly buttonClass =
    'rounded-full border border-zinc-700 bg-zinc-800 px-4 py-2 text-sm font-bold text-white cursor-pointer transition-colors hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

  protected async more(): Promise<void> {
    const firstAdded = this.comments().length;
    if (!(await this.loadMore()())) return;
    afterNextRender(() => this.items()[firstAdded]?.focus(), { injector: this.injector });
  }
}
