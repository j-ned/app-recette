import { Component, inject, input, output } from '@angular/core';
import type { CommentChange } from '../../recipe-feedback/domain/comment-change';
import type { CommentRow } from '../../recipe-feedback/domain/comment-row';
import { HttpModerationGateway } from '../infra/http-moderation.gateway';
import { ModerationFacade } from '../moderation.facade';
import { ModerationGateway } from '../domain/moderation.gateway';

@Component({
  selector: 'app-comment-moderation',
  providers: [ModerationFacade, { provide: ModerationGateway, useClass: HttpModerationGateway }],
  host: { class: 'contents' },
  template: `
    <button
      type="button"
      (click)="moderation.toggleComment(comment(), emitChange)"
      [attr.aria-describedby]="describedBy()"
      [class]="actionClass"
    >
      {{ comment().hidden ? 'Rétablir' : 'Masquer' }}
    </button>
    @if (!comment().canDelete) {
      <button
        type="button"
        (click)="moderation.deleteComment(comment(), emitChange)"
        [attr.aria-describedby]="describedBy()"
        [class]="actionClass"
      >
        Supprimer
      </button>
    }
  `,
})
export class CommentModeration {
  readonly comment = input.required<CommentRow>();
  /** Id de l'en-tête du commentaire, lu par les lecteurs d'écran avec chaque action. */
  readonly describedBy = input.required<string>();
  readonly moderated = output<CommentChange>();
  protected readonly moderation = inject(ModerationFacade);

  protected readonly actionClass =
    'cursor-pointer rounded-full border border-zinc-700 bg-zinc-900 px-3 py-1 text-sm font-semibold text-white transition-colors hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

  protected readonly emitChange = (change: CommentChange): void => {
    this.moderated.emit(change);
  };
}
