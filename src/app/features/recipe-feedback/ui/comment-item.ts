import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import type { CreateCommentInput } from '../../../core/models/recipe-comment.model';
import type { CommentRow } from '../domain/comment-row';
import { HiddenNotice } from '../../../shared/ui/hidden-notice';
import type { CommentChange } from '../domain/comment-change';
import { CommentModeration } from '../../moderation/ui/comment-moderation';
import { CommentForm } from './comment-form';

@Component({
  selector: 'app-comment-item',
  imports: [CommentForm, CommentModeration, HiddenNotice],
  host: {
    role: 'article',
    tabindex: '-1',
    '[attr.aria-labelledby]': 'headingId()',
    class:
      'block space-y-2 rounded-lg bg-zinc-800 p-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white',
  },
  template: `
    <p [id]="headingId()" class="flex flex-wrap items-center gap-2 text-sm">
      <span class="font-semibold text-white">{{ comment().authorName }}</span
      >&ngsp;
      <span
        class="rounded-full px-2 py-0.5 text-xs font-semibold"
        [class]="
          comment().kind === 'suggestion'
            ? 'bg-amber-950 text-amber-300'
            : 'bg-sky-950 text-sky-300'
        "
        >{{ comment().kindLabel }}</span
      >&ngsp;
      <time
        [attr.datetime]="comment().createdAt"
        [title]="comment().publishedAt"
        class="text-zinc-400"
        >{{ comment().publishedAgo }}</time
      >
      @if (comment().edited) {
        <span class="text-zinc-400">(modifié)</span>
      }
      @if (comment().hidden) {
        <app-hidden-notice variant="badge" />
      }
    </p>
    @if (editing()) {
      @defer (on immediate) {
        <app-comment-form
          mode="edit"
          [idPrefix]="editIdPrefix()"
          [initial]="draftSeed()"
          [save]="saveEdit"
          (cancelled)="stopEditing()"
        />
      }
    } @else {
      <p class="whitespace-pre-line break-words text-zinc-300">{{ comment().body }}</p>
      @if (comment().canEdit || comment().canDelete || moderator()) {
        <div class="flex flex-wrap gap-3">
          @if (comment().canEdit) {
            <button
              #editButton
              type="button"
              (click)="startEditing()"
              [attr.aria-describedby]="headingId()"
              [class]="actionClass"
            >
              Modifier
            </button>
          }
          @if (comment().canDelete) {
            <button
              type="button"
              (click)="remove()(comment().id)"
              [attr.aria-describedby]="headingId()"
              [class]="actionClass"
            >
              Supprimer
            </button>
          }
          @if (moderator()) {
            @defer (on immediate) {
              <app-comment-moderation
                [comment]="comment()"
                [describedBy]="headingId()"
                (moderated)="moderated()($event)"
              />
            }
          }
        </div>
      }
    }
  `,
})
export class CommentItem {
  readonly comment = input.required<CommentRow>();
  /** `true` quand la modification est enregistrée. */
  readonly edit =
    input.required<(commentId: string, input: CreateCommentInput) => Promise<boolean>>();
  readonly remove = input.required<(commentId: string) => Promise<void>>();
  readonly moderator = input.required<boolean>();
  readonly moderated = input.required<(change: CommentChange) => void>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly editButton = viewChild<ElementRef<HTMLButtonElement>>('editButton');

  protected readonly editing = signal(false);
  protected readonly headingId = computed(() => `comment-${this.comment().id}-heading`);
  protected readonly editIdPrefix = computed(() => `comment-${this.comment().id}-edit`);
  // Une nouvelle ligne au contenu identique ne doit pas réinitialiser le brouillon en cours.
  protected readonly draftSeed = computed(
    () => ({ kind: this.comment().kind, body: this.comment().body }),
    { equal: (a, b) => a.kind === b.kind && a.body === b.body },
  );

  protected readonly actionClass =
    'cursor-pointer rounded-full border border-zinc-700 bg-zinc-900 px-3 py-1 text-sm font-semibold text-white transition-colors hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

  protected readonly saveEdit = async (input: CreateCommentInput): Promise<boolean> => {
    const saved = await this.edit()(this.comment().id, input);
    if (saved) this.stopEditing();
    return saved;
  };

  focus(): void {
    this.host.nativeElement.focus();
  }

  protected startEditing(): void {
    this.editing.set(true);
  }

  protected stopEditing(): void {
    this.editing.set(false);
    afterNextRender(() => this.editButton()?.nativeElement.focus(), { injector: this.injector });
  }
}
