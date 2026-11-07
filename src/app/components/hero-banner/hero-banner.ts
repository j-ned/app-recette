import { Component, inject, input } from '@angular/core';
import { Recipe } from '../../core/models/recipe.model';
import { RecipeService } from '../../core/services/recipe.service';

@Component({
  selector: 'app-hero-banner',
  template: `
    @if (recipe(); as r) {
      <div
        class="relative w-full h-[70vh] sm:h-[80vh] min-h-[500px] max-h-[850px] overflow-hidden select-none bg-zinc-950"
      >
        <!-- Image de fond avec overlay cinématographique -->
        <div class="absolute inset-0">
          <img
            [src]="r.bannerUrl || r.imageUrl"
            [alt]="r.title"
            class="w-full h-full object-cover object-center filter brightness-90 transform scale-105 transition-transform duration-1000 ease-out"
          />
          <!-- Dégradés façon Netflix : gauche sombre pour le texte, bas sombre pour fondre dans les rangées -->
          <div
            class="absolute inset-0 bg-gradient-to-r from-zinc-950 via-zinc-950/70 to-transparent"
          ></div>
          <div
            class="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/30 to-transparent"
          ></div>
          <div class="absolute inset-0 bg-radial from-transparent to-zinc-950/40"></div>
        </div>

        <!-- Contenu Hero -->
        <div
          class="relative h-full max-w-7xl mx-auto px-4 md:px-12 flex flex-col justify-end pb-16 sm:pb-24 z-10"
        >
          <div class="max-w-2xl space-y-4">
            <!-- Badge N Series / Top Recette -->
            <div class="flex items-center gap-2 text-xs font-bold tracking-widest uppercase">
              <span
                class="inline-flex items-center gap-1.5 bg-red-600 text-white px-2 py-0.5 rounded text-[10px] font-black tracking-wider"
              >
                ORIGINAL
              </span>
              <span class="text-zinc-300">RECETTE DU CHEF</span>
            </div>

            <!-- Grand Titre -->
            <h1
              class="text-3xl sm:text-5xl lg:text-6xl font-black text-white leading-tight tracking-tight drop-shadow-2xl"
            >
              {{ r.title }}
            </h1>

            <!-- Métadonnées style Netflix -->
            <div class="flex flex-wrap items-center gap-3 text-xs sm:text-sm font-semibold">
              <span class="text-green-400 font-bold tracking-wide">
                {{ r.matchPercentage }}% Recommandé
              </span>
              <span
                class="px-1.5 py-0.5 border border-zinc-500 rounded text-zinc-300 text-xs uppercase"
              >
                {{ r.difficulty }}
              </span>
              <span class="text-zinc-300 flex items-center gap-1">
                ⏱️ {{ r.prepTimeMinutes + r.cookTimeMinutes }} min
              </span>
              <span class="text-zinc-400"> 👥 {{ r.servings }} pers. </span>
              @if (r.caloriesPerServing) {
                <span class="text-zinc-400"> 🔥 {{ r.caloriesPerServing }} kcal </span>
              }
            </div>

            <!-- Synopsis accrocheur -->
            <p
              class="text-zinc-300 text-sm sm:text-base line-clamp-3 leading-relaxed drop-shadow max-w-xl"
            >
              {{ r.synopsis }}
            </p>

            <!-- Boutons d'action Netflix -->
            <div class="flex flex-wrap items-center gap-3 pt-2">
              <!-- Bouton Cuisiner (Play) -->
              <button
                type="button"
                (click)="recipeService.startCookingMode(r)"
                class="flex items-center gap-2 bg-white hover:bg-zinc-200 text-zinc-950 font-bold px-6 py-3 rounded-md transition-all duration-200 hover:scale-105 active:scale-95 shadow-xl cursor-pointer"
              >
                <svg class="w-6 h-6 fill-current" viewBox="0 0 24 24">
                  <path d="M8 5v14l11-7z" />
                </svg>
                <span class="text-base">Cuisiner</span>
              </button>

              <!-- Bouton Plus d'infos -->
              <button
                type="button"
                (click)="recipeService.openRecipeDetail(r)"
                class="flex items-center gap-2 bg-zinc-600/70 hover:bg-zinc-600/90 text-white font-semibold px-5 py-3 rounded-md backdrop-blur-sm transition-all duration-200 hover:scale-105 active:scale-95 cursor-pointer"
              >
                <svg class="w-6 h-6 stroke-current fill-none" stroke-width="2" viewBox="0 0 24 24">
                  <circle cx="12" cy="12" r="10" />
                  <path d="M12 16v-4" stroke-linecap="round" />
                  <path d="M12 8h.01" stroke-linecap="round" />
                </svg>
                <span class="text-base">Détails</span>
              </button>

              <!-- Bouton Ma Liste (Favori) -->
              <button
                type="button"
                (click)="recipeService.toggleFavorite(r.id)"
                class="w-12 h-12 rounded-full border-2 border-zinc-400/60 hover:border-white bg-zinc-900/60 hover:bg-zinc-800/80 text-white flex items-center justify-center transition-all duration-200 hover:scale-110 active:scale-90 cursor-pointer"
                [attr.aria-label]="
                  recipeService.isFavorite(r.id) ? 'Retirer de ma liste' : 'Ajouter à ma liste'
                "
              >
                @if (recipeService.isFavorite(r.id)) {
                  <svg class="w-6 h-6 text-red-500 fill-current" viewBox="0 0 24 24">
                    <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
                  </svg>
                } @else {
                  <svg
                    class="w-6 h-6 text-white stroke-current fill-none"
                    stroke-width="2"
                    viewBox="0 0 24 24"
                  >
                    <path
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      d="M12 4.5v15m7.5-7.5h-15"
                    />
                  </svg>
                }
              </button>
            </div>
          </div>
        </div>
      </div>
    }
  `,
})
export class HeroBannerComponent {
  readonly recipe = input<Recipe | null>(null);
  protected readonly recipeService = inject(RecipeService);
}
