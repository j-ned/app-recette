import { Component, computed, input, output } from '@angular/core';
import type { VoteTally, VoteValue } from '../../../core/models/recipe-vote.model';
import { Icon } from '../../../shared/ui/icon/icon';

@Component({
  selector: 'app-vote-buttons',
  imports: [Icon],
  host: { class: 'flex flex-wrap items-center gap-3' },
  template: `
    <button
      type="button"
      [attr.aria-pressed]="liked()"
      (click)="voted.emit(1)"
      [class]="thumbClass"
    >
      <app-icon
        [name]="liked() ? 'thumbs-up-fill' : 'thumbs-up'"
        class="size-5"
        [class.text-green-400]="liked()"
      />
      <span class="sr-only">J’aime</span> {{ tally().up }}
    </button>
    <button
      type="button"
      [attr.aria-pressed]="disliked()"
      (click)="voted.emit(-1)"
      [class]="thumbClass"
    >
      <app-icon
        [name]="disliked() ? 'thumbs-down-fill' : 'thumbs-down'"
        class="size-5"
        [class.text-red-400]="disliked()"
      />
      <span class="sr-only">Je n’aime pas</span> {{ tally().down }}
    </button>
  `,
})
export class VoteButtons {
  readonly tally = input.required<VoteTally>();
  readonly voted = output<VoteValue>();

  protected readonly liked = computed(() => this.tally().mine === 1);
  protected readonly disliked = computed(() => this.tally().mine === -1);
  protected readonly thumbClass =
    'inline-flex items-center gap-2 rounded-full border border-zinc-700 bg-zinc-800 px-4 py-2 text-sm font-bold text-white cursor-pointer transition-colors hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';
}
