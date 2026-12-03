import { Component, computed, input } from '@angular/core';
import type { RecipeRating } from '../../core/models/recipe-rating.model';
import { ratingLabel } from './rating-label';

const KIND_CLASSES = {
  new: 'rounded bg-zinc-800 px-2 py-0.5 text-[10px] font-bold text-zinc-200',
  rated: 'font-semibold text-green-400',
} as const;

@Component({
  selector: 'app-rating-badge',
  host: { '[class]': 'hostClass()' },
  template: `
    <span>{{ label().text }}</span>
    @if (label().hint; as hint) {
      <span class="sr-only">, {{ hint }}</span>
    }
  `,
})
export class RatingBadge {
  readonly rating = input.required<RecipeRating>();

  protected readonly label = computed(() => ratingLabel(this.rating()));
  protected readonly hostClass = computed(() => `w-fit ${KIND_CLASSES[this.label().kind]}`);
}
