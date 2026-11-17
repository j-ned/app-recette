import { Component, computed, input, output } from '@angular/core';
import type { MessageRow } from '../domain/message-thread';

type Citation = NonNullable<MessageRow['citation']>;

@Component({
  selector: 'app-cited-recipe',
  host: { class: 'block' },
  template: `
    @let cited = citation();
    @if (cited.kind === 'recipe') {
      <button
        type="button"
        (click)="opened.emit(cited.recipeId)"
        [attr.aria-labelledby]="ids().action + ' ' + ids().title"
        [attr.aria-describedby]="ids().details"
        class="flex cursor-pointer items-center gap-3 rounded-lg bg-zinc-800 p-2 text-left text-zinc-200 hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        <img [src]="cited.imageUrl" alt="" class="h-16 w-16 rounded-md object-cover" />
        <span class="flex flex-col">
          <span [id]="ids().action" class="sr-only">Voir la recette</span>
          <span [id]="ids().title" class="font-semibold text-white">{{ cited.title }}</span>
          <span [id]="ids().details" class="text-sm text-zinc-400">
            <span>{{ cited.category }}</span> · <span>{{ cited.minutesLabel }}</span>
          </span>
        </span>
      </button>
    } @else {
      <p class="text-sm text-zinc-400">Recette indisponible</p>
    }
  `,
})
export class CitedRecipe {
  readonly citation = input.required<Citation>();
  /** Identifiant du message : rend uniques, d'une carte à l'autre, les ids qui nomment le bouton. */
  readonly messageId = input.required<string>();
  /** Identifiant de la recette dont la fiche est demandée. */
  readonly opened = output<string>();

  protected readonly ids = computed(() => {
    const prefix = `cited-${this.messageId()}`;
    return { action: `${prefix}-action`, title: `${prefix}-title`, details: `${prefix}-details` };
  });
}
