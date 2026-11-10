import { Directive, computed, inject, input } from '@angular/core';
import { Recipe } from '../../../core/models/recipe.model';
import { NotificationStore } from '../../../core/notifications/notification-store';
import { FavoritesStore, type FavoriteOutcome } from '../favorites.store';

type Applied = Extract<FavoriteOutcome, 'added' | 'removed'>;

const isApplied = (outcome: FavoriteOutcome): outcome is Applied =>
  outcome === 'added' || outcome === 'removed';

const appliedText = (title: string, outcome: Applied): string =>
  outcome === 'added'
    ? `Recette « ${title} » ajoutée à Ma liste.`
    : `Recette « ${title} » retirée de Ma liste.`;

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
  private readonly notifications = inject(NotificationStore);

  readonly pressed = computed(() => this.favorites.has(this.recipe().id));
  protected readonly label = computed(() => `Ma liste : ${this.recipe().title}`);

  protected toggle(): void {
    void this.toggleAndAnnounce(this.recipe());
  }

  private async toggleAndAnnounce({ id, title }: Recipe): Promise<void> {
    const outcome = await this.favorites.toggle(id);
    if (isApplied(outcome)) {
      this.notifications.notify({ kind: 'success', text: appliedText(title, outcome) });
    }
  }
}
