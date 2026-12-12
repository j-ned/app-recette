import { Component, ElementRef, Injector, afterNextRender, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Recipe } from '../../../core/models/recipe.model';
import { RecipeService } from '../../../core/services/recipe.service';
import { FavoriteToggle } from '../../favorites/ui/favorite-toggle';
import { FocusOnArrival } from './focus-on-arrival';
import { Icon } from '../../../shared/ui/icon/icon';
import { PhotoSrcsetPipe, ResizedPhotoPipe } from '../../../shared/images/photo-variants';

@Component({
  selector: 'app-my-favorites-page',
  imports: [RouterLink, FavoriteToggle, FocusOnArrival, Icon, ResizedPhotoPipe, PhotoSrcsetPipe],
  template: `
    <section aria-labelledby="my-favorites-title" class="space-y-6">
      <h2
        id="my-favorites-title"
        appFocusOnArrival
        class="text-xl font-bold text-white focus:outline-none"
      >
        Mes favoris
      </h2>

      @let state = recipes.catalogueState().status;
      @if (state === 'unavailable') {
        <p
          role="alert"
          class="rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm text-red-100"
        >
          Impossible de charger vos favoris.
        </p>
        <button
          type="button"
          (click)="recipes.reloadCatalogue()"
          [attr.aria-busy]="recipes.catalogueRetrying()"
          class="rounded-md bg-zinc-800 px-4 py-2 text-sm font-semibold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Réessayer
        </button>
      } @else if (state !== 'loading') {
        @let favorites = recipes.favoriteRecipes();
        @if (favorites.length === 0) {
          <p class="text-zinc-300">Vous n’avez encore aucun favori.</p>
          <a
            routerLink="/"
            class="inline-block rounded-md bg-red-600 px-4 py-2.5 font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Parcourir le catalogue
          </a>
        } @else {
          <ul class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            @for (recipe of favorites; track recipe.id; let i = $index) {
              <li
                class="flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-zinc-900/60"
              >
                <img
                  [src]="recipe.imageUrl | resizedPhoto"
                  [attr.srcset]="recipe.imageUrl | photoSrcset"
                  sizes="(min-width: 1280px) 33vw, (min-width: 640px) 50vw, 100vw"
                  alt=""
                  [loading]="i < 3 ? 'eager' : 'lazy'"
                  decoding="async"
                  class="aspect-video w-full bg-zinc-800 object-cover"
                />
                <div class="flex flex-1 items-start justify-between gap-3 p-4">
                  <h3 class="min-w-0 line-clamp-2 text-base font-semibold text-white">
                    {{ recipe.title }}
                  </h3>
                  <button
                    type="button"
                    [appFavoriteToggle]="recipe"
                    [attr.data-favorite-id]="recipe.id"
                    (click)="keepFocusAfterRemoving(favorites, i)"
                    class="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full border border-zinc-500 text-red-500 hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  >
                    <app-icon name="check-fill" class="size-5" />
                  </button>
                </div>
              </li>
            }
          </ul>
        }
      }
    </section>
  `,
})
export default class MyFavoritesPage {
  protected readonly recipes = inject(RecipeService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  /** La ligne retirée disparaît avec son bouton : le focus irait sinon sur `body` (WCAG 2.4.3). */
  protected keepFocusAfterRemoving(favorites: readonly Recipe[], index: number): void {
    const neighbour = favorites[index + 1] ?? favorites[index - 1];
    afterNextRender(
      () => {
        const target =
          neighbour === undefined
            ? this.host.nativeElement.querySelector<HTMLElement>('#my-favorites-title')
            : this.host.nativeElement.querySelector<HTMLElement>(
                `[data-favorite-id="${CSS.escape(neighbour.id)}"]`,
              );
        target?.focus();
      },
      { injector: this.injector },
    );
  }
}
