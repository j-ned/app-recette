import { Component, computed, inject, signal } from '@angular/core';
import { RecipeService } from '../../core/services/recipe.service';
import { FavoriteToggle } from '../../features/favorites/ui/favorite-toggle';
import { Recipe } from '../../core/models/recipe.model';

@Component({
  selector: 'app-recipe-detail-modal',
  imports: [FavoriteToggle],
  template: `
    @if (recipeService.selectedRecipe(); as r) {
      <!-- Backdrop sombre Netflix -->
      <div
        class="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex justify-center items-start overflow-y-auto p-2 sm:p-4 md:p-6 animate-fadeIn"
        tabindex="-1"
        (click)="onBackdropClick($event)"
        (keydown.escape)="onBackdropClick($event)"
      >
        <!-- Modal Card -->
        <div
          class="relative w-full max-w-4xl bg-zinc-900 border border-zinc-800 rounded-xl overflow-hidden shadow-2xl my-6 sm:my-10 text-white animate-scaleUp"
        >
          <!-- Bouton Fermer Netflix rond en haut à droite -->
          <button
            type="button"
            (click)="recipeService.closeRecipeDetail()"
            aria-label="Fermer"
            class="absolute top-4 right-4 z-30 w-10 h-10 rounded-full bg-zinc-950/80 hover:bg-zinc-800 text-white flex items-center justify-center transition-colors cursor-pointer border border-white/20 shadow-lg"
          >
            ✕
          </button>

          <!-- Grand Header Image / Bannière -->
          <div
            class="relative w-full aspect-16/9 sm:aspect-21/9 max-h-[460px] overflow-hidden bg-zinc-950"
          >
            <img
              [src]="r.bannerUrl || r.imageUrl"
              [alt]="r.title"
              class="w-full h-full object-cover filter brightness-90"
            />
            <div
              class="absolute inset-0 bg-gradient-to-t from-zinc-900 via-zinc-900/40 to-transparent"
            ></div>

            <!-- Titre et actions superposés -->
            <div class="absolute bottom-6 left-6 right-6 space-y-3 z-10">
              <span
                class="inline-block bg-red-600 text-white text-[10px] font-black uppercase px-2 py-0.5 rounded tracking-widest"
              >
                {{ r.category }}
              </span>
              <h2 class="text-2xl sm:text-4xl font-black text-white leading-tight drop-shadow-lg">
                {{ r.title }}
              </h2>

              <div class="flex flex-wrap items-center gap-3 pt-1">
                <!-- Bouton Cuisiner -->
                <button
                  type="button"
                  (click)="recipeService.startCookingMode(r)"
                  class="flex items-center gap-2 bg-white hover:bg-zinc-200 text-black font-bold px-5 py-2.5 rounded-md shadow-lg transition-transform hover:scale-105 active:scale-95 cursor-pointer"
                >
                  <svg class="w-5 h-5 fill-current" viewBox="0 0 24 24">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                  <span>Cuisiner en direct</span>
                </button>

                <!-- Bouton Favori -->
                <button
                  type="button"
                  [appFavoriteToggle]="r"
                  #favorite="favoriteToggle"
                  class="w-10 h-10 rounded-full border border-zinc-500 bg-zinc-800/80 hover:bg-zinc-700 text-white flex items-center justify-center transition-transform hover:scale-110 active:scale-95 cursor-pointer"
                >
                  @if (favorite.pressed()) {
                    <svg class="w-5 h-5 text-red-500 fill-current" viewBox="0 0 24 24">
                      <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
                    </svg>
                  } @else {
                    <svg
                      class="w-5 h-5 text-white stroke-current fill-none"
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

                <!-- Bouton Imprimer / Fiche Cuisine -->
                <button
                  type="button"
                  (click)="printRecipe()"
                  class="w-10 h-10 rounded-full border border-zinc-500 bg-zinc-800/80 hover:bg-zinc-700 text-white flex items-center justify-center transition-transform hover:scale-110 active:scale-95 cursor-pointer"
                  title="Imprimer ou enregistrer en PDF la fiche recette"
                >
                  <svg
                    class="w-5 h-5"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    viewBox="0 0 24 24"
                  >
                    <path
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      d="M6.72 13.829c-.24-1.076-.67-2.072-1.258-2.955C4.698 9.774 4 8.468 4 7a7 7 0 1 1 14 0c0 1.468-.698 2.774-1.462 3.874-.588.883-1.018 1.879-1.258 2.955M9 20h6m-4-4h2"
                    />
                  </svg>
                </button>

                @if (r.canEdit) {
                  <button
                    type="button"
                    (click)="confirmDelete(r.id)"
                    class="w-10 h-10 rounded-full border border-zinc-700 bg-zinc-950/60 hover:bg-red-950/80 text-zinc-400 hover:text-red-400 flex items-center justify-center transition-colors cursor-pointer"
                    title="Supprimer cette recette"
                  >
                    <svg
                      class="w-4 h-4"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                      viewBox="0 0 24 24"
                    >
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0"
                      />
                    </svg>
                  </button>
                }
              </div>
            </div>
          </div>

          <!-- Corps de la modale -->
          <div class="p-6 sm:p-8 space-y-8">
            <!-- Grille métadonnées & Synopsis -->
            <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
              <!-- Colonne principale : Métadonnées + Synopsis -->
              <div class="md:col-span-2 space-y-4">
                <div class="flex flex-wrap items-center gap-3 text-xs sm:text-sm font-semibold">
                  <span class="text-green-400 font-bold">
                    {{ r.matchPercentage }}% Recommandé
                  </span>
                  <span class="px-2 py-0.5 border border-zinc-600 rounded text-zinc-300 text-xs">
                    {{ r.difficulty }}
                  </span>
                  <span class="text-zinc-400"> Prépa: {{ r.prepTimeMinutes }} min </span>
                  <span class="text-zinc-400"> Cuisson: {{ r.cookTimeMinutes }} min </span>
                  @if (r.caloriesPerServing) {
                    <span class="text-zinc-400"> {{ r.caloriesPerServing }} kcal / part </span>
                  }
                </div>

                <p class="text-zinc-300 text-sm sm:text-base leading-relaxed">
                  {{ r.synopsis }}
                </p>

                <!-- Tags / Genres façon Netflix -->
                <div class="flex flex-wrap items-center gap-2 pt-2">
                  <span class="text-xs text-zinc-500 font-medium">Tags :</span>
                  @for (tag of r.tags; track tag) {
                    <span
                      class="text-xs bg-zinc-800 text-zinc-300 px-2.5 py-1 rounded-full border border-zinc-700/60"
                    >
                      {{ tag }}
                    </span>
                  }
                </div>
              </div>

              <!-- Colonne droite : Sélecteur de portions interactif -->
              <div class="bg-zinc-950/60 p-4 rounded-xl border border-zinc-800 space-y-3">
                <div class="text-xs text-zinc-400 font-semibold uppercase tracking-wider">
                  Ajuster les convives
                </div>
                <div
                  class="flex items-center justify-between bg-zinc-900 rounded-lg p-2 border border-zinc-700/80"
                >
                  <button
                    type="button"
                    (click)="adjustServings(-1, r.servings)"
                    [disabled]="currentServings() <= 1"
                    class="w-8 h-8 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center font-bold text-lg"
                  >
                    -
                  </button>
                  <span class="text-base font-bold text-white">
                    {{ currentServings() }} personnes
                  </span>
                  <button
                    type="button"
                    (click)="adjustServings(1, r.servings)"
                    class="w-8 h-8 rounded bg-zinc-800 hover:bg-zinc-700 flex items-center justify-center font-bold text-lg"
                  >
                    +
                  </button>
                </div>
                <p class="text-[11px] text-zinc-500">
                  Les quantités d’ingrédients s’ajustent automatiquement pour
                  {{ currentServings() }} personnes.
                </p>
              </div>
            </div>

            <!-- Séparateur -->
            <hr class="border-zinc-800" />

            <!-- Ingrédients & Liste de courses -->
            <div class="space-y-4">
              <div class="flex items-center justify-between">
                <h3 class="text-lg font-bold text-white flex items-center gap-2">
                  <span>🛒</span> Ingrédients & Liste de courses
                </h3>
                <span class="text-xs text-zinc-400">
                  Cochez les ingrédients que vous avez déjà
                </span>
              </div>

              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                @for (ing of scaledIngredients(); track ing.name) {
                  <label
                    class="flex items-center gap-3 p-3 rounded-lg bg-zinc-950/50 border border-zinc-800 hover:border-zinc-700 cursor-pointer transition-colors"
                    [class.opacity-50]="checkedIngredients().has(ing.name)"
                  >
                    <input
                      type="checkbox"
                      [checked]="checkedIngredients().has(ing.name)"
                      (change)="toggleIngredientCheck(ing.name)"
                      class="w-4 h-4 rounded accent-red-600 cursor-pointer"
                    />
                    <div class="flex-1 flex justify-between items-center text-sm">
                      <span
                        [class.line-through]="checkedIngredients().has(ing.name)"
                        class="text-zinc-200"
                      >
                        {{ ing.name }}
                      </span>
                      <span
                        class="font-bold text-zinc-400 text-xs bg-zinc-800/80 px-2 py-0.5 rounded"
                      >
                        {{ ing.amount }}
                      </span>
                    </div>
                  </label>
                }
              </div>
            </div>

            <!-- Séparateur -->
            <hr class="border-zinc-800" />

            <!-- Épisodes / Étapes de préparation -->
            <div class="space-y-4">
              <div class="flex items-center justify-between">
                <h3 class="text-lg font-bold text-white flex items-center gap-2">
                  <span>🎬</span> Les Étapes de la Recette ({{ r.steps.length }} épisodes)
                </h3>
              </div>

              <div class="space-y-3">
                @for (step of r.steps; track step.order) {
                  <div
                    class="p-4 rounded-xl bg-zinc-950/60 border border-zinc-800/80 space-y-2 hover:border-zinc-700 transition-colors"
                  >
                    <div class="flex items-center justify-between">
                      <div class="flex items-center gap-3">
                        <span
                          class="w-7 h-7 rounded-full bg-red-600/20 text-red-500 border border-red-500/30 flex items-center justify-center text-xs font-black"
                        >
                          {{ step.order }}
                        </span>
                        <h4 class="font-bold text-sm sm:text-base text-zinc-100">
                          {{ step.title || 'Étape ' + step.order }}
                        </h4>
                      </div>
                    </div>
                    <p class="text-zinc-300 text-sm leading-relaxed pl-10">
                      {{ step.instruction }}
                    </p>
                    @if (step.tip) {
                      <div
                        class="ml-10 text-xs text-amber-400/90 bg-amber-500/10 border border-amber-500/20 rounded p-2 flex items-center gap-2"
                      >
                        <span>💡</span>
                        <span>Astuce du Chef : {{ step.tip }}</span>
                      </div>
                    }
                  </div>
                }
              </div>
            </div>

            <!-- Recettes Similaires / Titres Similaires Netflix -->
            @if (similarRecipes().length > 0) {
              <div class="space-y-4 pt-4 border-t border-zinc-800">
                <h3 class="text-lg font-bold text-white">Titres Similaires</h3>
                <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  @for (sim of similarRecipes(); track sim.id) {
                    <div
                      role="button"
                      tabindex="0"
                      (click)="recipeService.openRecipeDetail(sim)"
                      (keydown.enter)="recipeService.openRecipeDetail(sim)"
                      (keydown.space)="$event.preventDefault(); recipeService.openRecipeDetail(sim)"
                      class="group relative rounded-lg overflow-hidden bg-zinc-950 border border-zinc-800 hover:border-zinc-600 cursor-pointer transition-all hover:scale-105"
                    >
                      <div class="aspect-16/10 w-full overflow-hidden">
                        <img
                          [src]="sim.imageUrl"
                          [alt]="sim.title"
                          class="w-full h-full object-cover"
                        />
                      </div>
                      <div class="p-2 space-y-1">
                        <h5
                          class="text-xs font-bold text-white line-clamp-1 group-hover:text-red-400"
                        >
                          {{ sim.title }}
                        </h5>
                        <div class="flex items-center justify-between text-[10px] text-zinc-400">
                          <span class="text-green-400">{{ sim.matchPercentage }}% Match</span>
                          <span>{{ sim.prepTimeMinutes + sim.cookTimeMinutes }} min</span>
                        </div>
                      </div>
                    </div>
                  }
                </div>
              </div>
            }
          </div>
        </div>
      </div>
    }
  `,
})
export class RecipeDetailModalComponent {
  protected readonly recipeService = inject(RecipeService);
  protected readonly checkedIngredients = signal<Set<string>>(new Set());

  // Servings multiplier
  private readonly userServings = signal<number | null>(null);

  protected readonly currentServings = computed<number>(() => {
    const r = this.recipeService.selectedRecipe();
    if (!r) return 4;
    return this.userServings() ?? r.servings;
  });

  protected readonly scaledIngredients = computed(() => {
    const r = this.recipeService.selectedRecipe();
    if (!r) return [];
    const baseServings = r.servings || 1;
    const current = this.currentServings();
    const ratio = current / baseServings;

    return r.ingredients.map((ing) => {
      // Ajuste les chiffres dans les quantités (ex: "300 g" -> "600 g")
      const scaledAmount = ing.amount.replace(/(\d+(?:[.,]\d+)?)/g, (match) => {
        const num = parseFloat(match.replace(',', '.'));
        const scaled = Math.round(num * ratio * 10) / 10;
        return String(scaled).replace('.', ',');
      });
      return { ...ing, amount: scaledAmount };
    });
  });

  protected readonly similarRecipes = computed<Recipe[]>(() => {
    const current = this.recipeService.selectedRecipe();
    if (!current) return [];
    return this.recipeService
      .recipes()
      .filter((r) => r.id !== current.id && r.category === current.category)
      .slice(0, 3);
  });

  protected adjustServings(delta: number, base: number): void {
    const current = this.userServings() ?? base;
    const next = Math.max(1, current + delta);
    this.userServings.set(next);
  }

  protected toggleIngredientCheck(name: string): void {
    this.checkedIngredients.update((set) => {
      const next = new Set(set);
      if (next.has(name)) {
        next.delete(name);
      } else {
        next.add(name);
      }
      return next;
    });
  }

  protected printRecipe(): void {
    if (typeof window !== 'undefined') {
      window.print();
    }
  }

  protected confirmDelete(id: string): void {
    if (confirm('Êtes-vous sûr de vouloir supprimer cette recette de votre catalogue ?')) {
      void this.recipeService.deleteRecipe(id);
    }
  }

  /** Ferme sur clic du fond lui-même (pas du contenu) ou sur Échap remonté du contenu. */
  protected onBackdropClick(event: Event): void {
    if (event instanceof MouseEvent && event.target !== event.currentTarget) return;
    this.recipeService.closeRecipeDetail();
  }
}
