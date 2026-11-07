import { Directive, computed, inject, input } from '@angular/core';
import { Recipe } from '../../../core/models/recipe.model';
import { FavoritesStore } from '../favorites.store';

@Directive({
  selector: 'button[appFavoriteToggle]',
  exportAs: 'favoriteToggle',
  host: {
    '[attr.aria-label]': 'label()',
    '[attr.aria-pressed]': 'pressed()',
    '(click)': 'toggle()',
  },
})
export class FavoriteToggle {
  readonly recipe = input.required<Recipe>({ alias: 'appFavoriteToggle' });
  private readonly favorites = inject(FavoritesStore);

  readonly pressed = computed(() => this.favorites.has(this.recipe().id));
  protected readonly label = computed(() => `Ma liste : ${this.recipe().title}`);

  protected toggle(): void {
    void this.favorites.toggle(this.recipe().id);
  }
}
