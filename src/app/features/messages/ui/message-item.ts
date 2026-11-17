import { Component, input, output } from '@angular/core';
import type { MessageRow } from '../domain/message-thread';
import { CitedRecipe } from './cited-recipe';

@Component({
  selector: 'app-message-item',
  imports: [CitedRecipe],
  host: {
    class: 'flex max-w-md flex-col gap-1',
    '[class.items-end]': 'row().fromViewer',
    '[class.items-start]': '!row().fromViewer',
  },
  template: `
    <p class="flex flex-wrap items-center gap-2 text-sm">
      <span class="font-semibold text-zinc-300">{{ row().author }}</span>
      <time [attr.datetime]="row().sentAt" [title]="row().sentAtExact" class="text-zinc-400">{{
        row().sentAgo
      }}</time>
    </p>
    <p class="rounded-2xl bg-zinc-800 px-4 py-2 break-words whitespace-pre-line text-zinc-200">
      {{ row().body }}
    </p>
    @if (row().citation; as citation) {
      <app-cited-recipe
        [citation]="citation"
        [messageId]="row().id"
        (opened)="recipeOpened.emit($event)"
      />
    }
  `,
})
export class MessageItem {
  readonly row = input.required<MessageRow>();
  /** Identifiant de la recette citée dont la fiche est demandée. */
  readonly recipeOpened = output<string>();
}
