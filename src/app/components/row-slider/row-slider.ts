import { Component, ElementRef, inject, input, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Recipe } from '../../core/models/recipe.model';
import { RecipeService } from '../../core/services/recipe.service';
import { FavoriteToggle } from '../../features/favorites/ui/favorite-toggle';
import { HiddenNotice } from '../../shared/ui/hidden-notice';
import { Icon } from '../../shared/ui/icon/icon';
import { RatingBadge } from '../../shared/ui/rating-badge';
import { VisibilityBadge } from '../../shared/ui/visibility-badge';
import { visibilityLabel } from '../../shared/ui/visibility-label';
import { FROM_CATALOGUE_STATE } from '../../features/recipes/domain/recipe-link-state';
import { PhotoSrcsetPipe, ResizedPhotoPipe } from '../../shared/images/photo-variants';

@Component({
  selector: 'app-row-slider',
  imports: [
    FavoriteToggle,
    HiddenNotice,
    Icon,
    RatingBadge,
    RouterLink,
    VisibilityBadge,
    ResizedPhotoPipe,
    PhotoSrcsetPipe,
  ],
  template: `
    @if (recipes().length > 0) {
      <section class="space-y-2 py-4 relative group/row select-none">
        <!-- En-tête de rangée -->
        <div class="px-4 md:px-12 flex items-center justify-between">
          <h2
            class="text-lg md:text-xl font-bold text-white tracking-wide flex items-center gap-2 group-hover/row:text-red-500 transition-colors"
          >
            {{ title() }}
            <span
              class="text-xs text-red-500 opacity-0 group-hover/row:opacity-100 transition-opacity font-medium hidden sm:inline"
            >
              Explorer tout &rsaquo;
            </span>
          </h2>
          <span class="text-xs text-zinc-400 font-medium">
            {{ recipes().length }} {{ recipes().length > 1 ? 'recettes' : 'recette' }}
          </span>
        </div>

        <!-- Conteneur carrousel avec boutons fléchés -->
        <div class="relative">
          <!-- Bouton Défilement Gauche -->
          <button
            type="button"
            (click)="scrollLeft()"
            aria-label="Défiler vers la gauche"
            class="absolute top-0 bottom-0 left-0 z-20 w-10 sm:w-12 bg-black/60 hover:bg-black/90 text-white flex items-center justify-center opacity-0 group-hover/row:opacity-100 transition-all duration-300 backdrop-blur-xs cursor-pointer"
          >
            <app-icon name="caret-left" class="w-6 h-6" />
          </button>

          <!-- Liste défilante horizontale -->
          <div
            #carousel
            class="flex items-stretch gap-3 md:gap-4 overflow-x-auto scrollbar-none px-4 md:px-12 py-3 scroll-smooth"
            style="scrollbar-width: none; -ms-overflow-style: none;"
          >
            @for (recipe of recipes(); track recipe.id; let i = $index) {
              <!-- Carte avec ou sans chiffre Top 10 -->
              <div
                class="flex-shrink-0 group/card relative rounded-md overflow-hidden bg-zinc-900 border border-zinc-800/80 transition-all duration-300 hover:scale-105 hover:z-30 hover:shadow-2xl hover:shadow-black/80 hover:border-zinc-600 flex flex-col cursor-pointer"
                [class]="isTop10() ? 'w-56 sm:w-64 md:w-72' : 'w-48 sm:w-56 md:w-64'"
              >
                <!-- Image de la recette -->
                <div class="relative w-full aspect-16/10 overflow-hidden bg-zinc-800">
                  <img
                    [src]="recipe.imageUrl | resizedPhoto"
                    [attr.srcset]="recipe.imageUrl | photoSrcset"
                    [attr.sizes]="isTop10() ? topCardSizes : cardSizes"
                    [alt]="recipe.title"
                    loading="lazy"
                    class="w-full h-full object-cover transition-transform duration-500 group-hover/card:scale-110"
                  />
                  <!-- Dégradé sur l'image -->
                  <div
                    class="absolute inset-0 bg-gradient-to-t from-zinc-950 via-transparent to-transparent"
                  ></div>

                  <!-- Numéro Top 10 : confiné à l'image pour ne jamais recouvrir le titre -->
                  @if (isTop10()) {
                    <span
                      class="absolute bottom-0 left-2 z-10 pointer-events-none select-none text-6xl sm:text-7xl md:text-8xl font-black text-black leading-[0.8] drop-shadow-[0_4px_8px_rgba(0,0,0,0.9)]"
                      style="-webkit-text-stroke: 3px #595959;"
                    >
                      {{ i + 1 }}
                    </span>
                  }

                  <!-- Badge Catégorie -->
                  <div class="absolute top-2 left-2 z-10">
                    <span
                      class="bg-black/70 backdrop-blur-xs text-white text-[10px] font-bold px-2 py-0.5 rounded tracking-wider border border-white/10 uppercase"
                    >
                      {{ recipe.category }}
                    </span>
                  </div>

                  @if (recipe.hiddenAt) {
                    <app-hidden-notice
                      variant="badge"
                      class="absolute bottom-2 z-10"
                      [class.left-2]="!isTop10()"
                      [class.right-2]="isTop10()"
                    />
                  }

                  <!-- Bouton Favori rapide -->
                  <button
                    type="button"
                    [appFavoriteToggle]="recipe"
                    #favorite="favoriteToggle"
                    class="absolute top-2 right-2 z-10 w-7 h-7 rounded-full bg-black/60 hover:bg-black/90 text-white flex items-center justify-center transition-transform hover:scale-110 active:scale-95"
                  >
                    @if (favorite.pressed()) {
                      <app-icon name="heart-fill" class="w-4 h-4 text-red-500" />
                    } @else {
                      <app-icon name="heart" class="w-4 h-4 text-zinc-300" />
                    }
                  </button>
                </div>

                <!-- Informations sous l'image -->
                <div class="p-3 flex-1 flex flex-col justify-between space-y-2">
                  <div>
                    <h3
                      class="text-sm font-bold text-white group-hover/card:text-red-400 transition-colors"
                    >
                      <a
                        [routerLink]="['/recettes', recipe.id]"
                        [state]="fromCatalogue"
                        class="block w-full text-left line-clamp-1 cursor-pointer after:absolute after:inset-0 after:rounded-md focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-white"
                      >
                        {{ recipe.title }}
                      </a>
                    </h3>
                    <p class="text-xs text-zinc-400 line-clamp-1 mt-0.5">
                      {{ recipe.synopsis }}
                    </p>
                    @if (visibilityLabel(recipe.visibility, { showPublic: false }); as label) {
                      <app-visibility-badge [label]="label" class="mt-1.5" />
                    }
                  </div>

                  <!-- Métadonnées & actions rapides -->
                  <div
                    class="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 pt-1 border-t border-zinc-800/60 text-[11px]"
                  >
                    <div class="flex items-center gap-2">
                      <div class="pointer-events-none relative z-20 rounded bg-zinc-900">
                        <app-rating-badge [rating]="recipe.rating" />
                      </div>
                      <span class="text-zinc-400">
                        {{ recipe.prepTimeMinutes + recipe.cookTimeMinutes }}m
                      </span>
                    </div>

                    <!-- Bouton Cuisiner express -->
                    <button
                      type="button"
                      (click)="recipeService.startCookingMode(recipe)"
                      class="relative z-10 flex items-center gap-1 bg-white hover:bg-zinc-200 text-black font-bold px-2 py-1 rounded text-[10px] transition-colors"
                    >
                      <app-icon name="play-fill" class="w-3 h-3" />
                      <span>Cuisiner</span>
                    </button>
                  </div>
                </div>
              </div>
            }
          </div>

          <!-- Bouton Défilement Droite -->
          <button
            type="button"
            (click)="scrollRight()"
            aria-label="Défiler vers la droite"
            class="absolute top-0 bottom-0 right-0 z-20 w-10 sm:w-12 bg-black/60 hover:bg-black/90 text-white flex items-center justify-center opacity-0 group-hover/row:opacity-100 transition-all duration-300 backdrop-blur-xs cursor-pointer"
          >
            <app-icon name="caret-right" class="w-6 h-6" />
          </button>
        </div>
      </section>
    }
  `,
})
export class RowSliderComponent {
  protected readonly cardSizes = '(min-width: 768px) 256px, (min-width: 640px) 224px, 192px';
  protected readonly topCardSizes = '(min-width: 768px) 288px, (min-width: 640px) 256px, 224px';
  readonly title = input.required<string>();
  readonly recipes = input.required<readonly Recipe[]>();
  readonly isTop10 = input<boolean>(false);

  protected readonly recipeService = inject(RecipeService);
  protected readonly visibilityLabel = visibilityLabel;
  protected readonly fromCatalogue = FROM_CATALOGUE_STATE;
  private readonly carouselRef = viewChild<ElementRef<HTMLDivElement>>('carousel');

  protected scrollLeft(): void {
    const el = this.carouselRef()?.nativeElement;
    if (el) {
      el.scrollBy({ left: -el.clientWidth * 0.75, behavior: 'smooth' });
    }
  }

  protected scrollRight(): void {
    const el = this.carouselRef()?.nativeElement;
    if (el) {
      el.scrollBy({ left: el.clientWidth * 0.75, behavior: 'smooth' });
    }
  }
}
