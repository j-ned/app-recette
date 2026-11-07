import { Component, ElementRef, inject, input, viewChild } from '@angular/core';
import { Recipe } from '../../core/models/recipe.model';
import { RecipeService } from '../../core/services/recipe.service';

@Component({
  selector: 'app-row-slider',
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
          <span class="text-xs text-zinc-500 font-medium">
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
            <svg
              class="w-6 h-6 transform -rotate-180"
              fill="none"
              stroke="currentColor"
              stroke-width="2.5"
              viewBox="0 0 24 24"
            >
              <path stroke-linecap="round" stroke-linejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
            </svg>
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
                role="button"
                tabindex="0"
                (click)="recipeService.openRecipeDetail(recipe)"
                (keydown.enter)="recipeService.openRecipeDetail(recipe)"
                (keydown.space)="$event.preventDefault(); recipeService.openRecipeDetail(recipe)"
              >
                <!-- Numéro Top 10 géant si activé -->
                @if (isTop10()) {
                  <div class="absolute -bottom-2 -left-2 z-20 pointer-events-none select-none">
                    <span
                      class="text-7xl sm:text-8xl md:text-9xl font-black text-black leading-none drop-shadow-[0_4px_8px_rgba(0,0,0,0.9)]"
                      style="-webkit-text-stroke: 3px #595959;"
                    >
                      {{ i + 1 }}
                    </span>
                  </div>
                }

                <!-- Image de la recette -->
                <div class="relative w-full aspect-16/10 overflow-hidden bg-zinc-800">
                  <img
                    [src]="recipe.imageUrl"
                    [alt]="recipe.title"
                    loading="lazy"
                    class="w-full h-full object-cover transition-transform duration-500 group-hover/card:scale-110"
                  />
                  <!-- Dégradé sur l'image -->
                  <div
                    class="absolute inset-0 bg-gradient-to-t from-zinc-950 via-transparent to-transparent"
                  ></div>

                  <!-- Badge Catégorie -->
                  <div class="absolute top-2 left-2 z-10">
                    <span
                      class="bg-black/70 backdrop-blur-xs text-white text-[10px] font-bold px-2 py-0.5 rounded tracking-wider border border-white/10 uppercase"
                    >
                      {{ recipe.category }}
                    </span>
                  </div>

                  <!-- Bouton Favori rapide -->
                  <button
                    type="button"
                    (click)="onFavoriteClick($event, recipe.id)"
                    class="absolute top-2 right-2 z-10 w-7 h-7 rounded-full bg-black/60 hover:bg-black/90 text-white flex items-center justify-center transition-transform hover:scale-110 active:scale-95"
                    [attr.aria-label]="recipeService.isFavorite(recipe.id) ? 'Retirer' : 'Favori'"
                  >
                    @if (recipeService.isFavorite(recipe.id)) {
                      <svg class="w-4 h-4 text-red-500 fill-current" viewBox="0 0 24 24">
                        <path
                          d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"
                        />
                      </svg>
                    } @else {
                      <svg
                        class="w-4 h-4 text-zinc-300 stroke-current fill-none"
                        stroke-width="2"
                        viewBox="0 0 24 24"
                      >
                        <path
                          stroke-linecap="round"
                          stroke-linejoin="round"
                          d="M21 8.25c0-2.485-2.099-4.5-4.688-4.5-1.935 0-3.597 1.126-4.312 2.733-.715-1.607-2.377-2.733-4.313-2.733C5.1 3.75 3 5.765 3 8.25c0 7.22 9 12 9 12s9-4.78 9-12Z"
                        />
                      </svg>
                    }
                  </button>
                </div>

                <!-- Informations sous l'image -->
                <div
                  class="p-3 flex-1 flex flex-col justify-between space-y-2"
                  [class.pl-12]="isTop10()"
                >
                  <div>
                    <h3
                      class="text-sm font-bold text-white line-clamp-1 group-hover/card:text-red-400 transition-colors"
                    >
                      {{ recipe.title }}
                    </h3>
                    <p class="text-xs text-zinc-400 line-clamp-1 mt-0.5">
                      {{ recipe.synopsis }}
                    </p>
                  </div>

                  <!-- Métadonnées & actions rapides -->
                  <div
                    class="flex items-center justify-between pt-1 border-t border-zinc-800/60 text-[11px]"
                  >
                    <div class="flex items-center gap-2">
                      <span class="text-green-400 font-bold">
                        {{ recipe.matchPercentage }}% Match
                      </span>
                      <span class="text-zinc-400">
                        {{ recipe.prepTimeMinutes + recipe.cookTimeMinutes }}m
                      </span>
                    </div>

                    <!-- Bouton Cuisiner express -->
                    <button
                      type="button"
                      (click)="onCookClick($event, recipe)"
                      class="flex items-center gap-1 bg-white hover:bg-zinc-200 text-black font-bold px-2 py-1 rounded text-[10px] transition-colors"
                    >
                      <svg class="w-3 h-3 fill-current" viewBox="0 0 24 24">
                        <path d="M8 5v14l11-7z" />
                      </svg>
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
            <svg
              class="w-6 h-6"
              fill="none"
              stroke="currentColor"
              stroke-width="2.5"
              viewBox="0 0 24 24"
            >
              <path stroke-linecap="round" stroke-linejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
            </svg>
          </button>
        </div>
      </section>
    }
  `,
})
export class RowSliderComponent {
  readonly title = input.required<string>();
  readonly recipes = input.required<Recipe[]>();
  readonly isTop10 = input<boolean>(false);

  protected readonly recipeService = inject(RecipeService);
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

  protected onFavoriteClick(event: MouseEvent, recipeId: string): void {
    event.stopPropagation();
    this.recipeService.toggleFavorite(recipeId);
  }

  protected onCookClick(event: MouseEvent, recipe: Recipe): void {
    event.stopPropagation();
    this.recipeService.startCookingMode(recipe);
  }
}
