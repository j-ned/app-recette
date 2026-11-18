import {
  Component,
  type ElementRef,
  afterNextRender,
  input,
  output,
  viewChildren,
} from '@angular/core';
import type { MessageRow } from '../domain/message-thread';
import { MessageItem } from './message-item';
import { SECONDARY_BUTTON_CLASS } from './secondary-button';

@Component({
  selector: 'app-message-thread',
  imports: [MessageItem],
  host: { class: 'block space-y-4' },
  template: `
    @if (hasOlder()) {
      <button type="button" (click)="olderRequested.emit()" [class]="buttonClass">
        Afficher les messages précédents
      </button>
    }
    <ol aria-label="Messages" class="flex flex-col gap-4">
      @for (row of rows(); track row.id) {
        <li
          #item
          tabindex="-1"
          class="flex rounded-lg focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          [class.justify-end]="row.fromViewer"
        >
          <app-message-item
            [row]="row"
            (recipeOpened)="recipeOpened.emit($event)"
            (removeRequested)="removeRequested.emit(row.id)"
          />
        </li>
      }
    </ol>
  `,
})
export class MessageThread {
  readonly rows = input.required<readonly MessageRow[]>();
  readonly hasOlder = input.required<boolean>();
  readonly olderRequested = output();
  readonly recipeOpened = output<string>();
  /** Identifiant du message dont la suppression est demandée. */
  readonly removeRequested = output<string>();

  protected readonly buttonClass = SECONDARY_BUTTON_CLASS;

  private readonly items = viewChildren<ElementRef<HTMLLIElement>>('item');

  // Saut immédiat, sans animation : respecte d'office prefers-reduced-motion.
  private readonly revealLatest = afterNextRender(() => {
    this.items().at(-1)?.nativeElement.scrollIntoView({ block: 'end' });
  });

  focusItem(index: number): void {
    this.items()[index]?.nativeElement.focus();
  }
}
