import { Component, computed, inject, input } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { Router } from '@angular/router';
import type { Recipe } from '../../../core/models/recipe.model';
import { shareLink } from '../../../core/browser/share-link';
import { NotificationStore } from '../../../core/notifications/notification-store';
import { Icon } from '../../../shared/ui/icon/icon';
import { isShareable, shareNotice } from '../domain/recipe-share';

/** Partage l'adresse de la recette, construite depuis son identifiant : la fiche peut être ouverte hors catalogue. */
@Component({
  selector: 'app-recipe-share-button',
  imports: [Icon],
  host: { class: 'contents' },
  template: `
    @if (shareable()) {
      <button
        type="button"
        (click)="share()"
        aria-label="Partager la recette"
        title="Partager la recette"
        class="w-10 h-10 rounded-full border border-zinc-500 bg-zinc-800/80 hover:bg-zinc-700 text-white flex items-center justify-center transition-transform hover:scale-110 active:scale-95 cursor-pointer"
      >
        <app-icon name="share-network" class="w-5 h-5" />
      </button>
    }
  `,
})
export class RecipeShareButton {
  readonly recipe = input.required<Recipe>();

  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly notifications = inject(NotificationStore);

  protected readonly shareable = computed(() => isShareable(this.recipe()));

  protected async share(): Promise<void> {
    const recipe = this.recipe();
    const path = this.router.serializeUrl(this.router.createUrlTree(['/recettes', recipe.id]));
    const url = new URL(path, this.document.baseURI).href;
    const notice = shareNotice(await shareLink({ title: recipe.title, url }), recipe, url);
    if (notice !== null) this.notifications.notify(notice);
  }
}
