import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { RecipeService } from '../../core/services/recipe.service';
import { FavoriteToggle } from '../../features/favorites/ui/favorite-toggle';
import { Recipe } from '../../core/models/recipe.model';
import { Icon } from '../../shared/ui/icon/icon';
import { ConfirmationFacade } from '../../core/dialogs/confirmation.facade';
import { recipeDeletionRequest } from '../../features/recipes/domain/recipe-deletion';
import {
  scaleQuantity,
  scaleStepText,
  servingsLabel,
} from '../../features/recipes/domain/servings-scale';
import { RecipeFeedback } from '../../features/recipe-feedback/ui/recipe-feedback';
import { SimilarRecipes } from '../../features/recipes/ui/similar-recipes';
import { RecipeShareButton } from '../../features/recipes/ui/recipe-share-button';
import { HiddenNotice } from '../../shared/ui/hidden-notice';
import { ModalSurface } from '../../shared/ui/dialog/modal-surface';
import { RatingBadge } from '../../shared/ui/rating-badge';
import { VisibilityBadge } from '../../shared/ui/visibility-badge';
import { visibilityLabel } from '../../shared/ui/visibility-label';
import { SessionStore } from '../../features/auth/session.store';
import { RecipeModeration } from '../../features/moderation/ui/recipe-moderation';
import { RecipeVisibilityPanel } from '../../features/recipe-visibility/ui/recipe-visibility-panel';
import { visibilityActions } from '../../features/recipe-visibility/domain/visibility-actions';

@Component({
  selector: 'app-recipe-detail-modal',
  imports: [
    FavoriteToggle,
    HiddenNotice,
    Icon,
    RatingBadge,
    RecipeFeedback,
    RecipeModeration,
    RecipeShareButton,
    RecipeVisibilityPanel,
    ModalSurface,
    SimilarRecipes,
    VisibilityBadge,
  ],
  template: `
    @if (recipeService.selectedRecipe(); as r) {
      <!-- Backdrop sombre Netflix -->
      <!-- Le lecteur de cuisine passe devant : la fiche reste montée pour y revenir intacte. -->
      <div
        [hidden]="recipeService.cookingModeRecipe() !== null"
        class="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex justify-center items-start overflow-y-auto p-2 sm:p-4 md:p-6 animate-fadeIn"
        tabindex="-1"
        (click)="onBackdropClick($event)"
        (keydown.escape)="onBackdropClick($event)"
      >
        <!-- Modal Card -->
        <div
          appModalSurface
          [initialFocus]="title"
          [attr.aria-labelledby]="titleId"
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
          <!-- Sans overflow-hidden : le menu de partage déborde sous l’en-tête, la carte rogne déjà l’image. -->
          <div class="relative w-full aspect-16/9 sm:aspect-21/9 max-h-[460px] bg-zinc-950">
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
              <h2
                #title
                [id]="titleId"
                tabindex="-1"
                class="text-2xl sm:text-4xl font-black text-white leading-tight drop-shadow-lg focus:outline-none"
              >
                {{ r.title }}
              </h2>
              @if (visibilityLabel(r.visibility, { showPublic: false }); as label) {
                <app-visibility-badge [label]="label" />
              }

              <div class="flex flex-wrap items-center gap-3 pt-1">
                <!-- Bouton Cuisiner -->
                <button
                  type="button"
                  (click)="recipeService.startCookingMode(r, currentServings())"
                  class="flex items-center gap-2 bg-white hover:bg-zinc-200 text-black font-bold px-5 py-2.5 rounded-md shadow-lg transition-transform hover:scale-105 active:scale-95 cursor-pointer"
                >
                  <app-icon name="play-fill" class="w-5 h-5" />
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
                    <app-icon name="check-fill" class="w-5 h-5 text-red-500" />
                  } @else {
                    <app-icon name="plus" class="w-5 h-5 text-white" />
                  }
                </button>

                <app-recipe-share-button [recipe]="r" />

                <!-- Bouton Imprimer / Fiche Cuisine -->
                <button
                  type="button"
                  (click)="printRecipe()"
                  class="w-10 h-10 rounded-full border border-zinc-500 bg-zinc-800/80 hover:bg-zinc-700 text-white flex items-center justify-center transition-transform hover:scale-110 active:scale-95 cursor-pointer"
                  title="Imprimer ou enregistrer en PDF la fiche recette"
                >
                  <app-icon name="printer" class="w-5 h-5" />
                </button>

                @if (r.canEdit) {
                  <button
                    type="button"
                    (click)="confirmDelete(r)"
                    class="w-10 h-10 rounded-full border border-zinc-700 bg-zinc-950/60 hover:bg-red-950/80 text-zinc-400 hover:text-red-400 flex items-center justify-center transition-colors cursor-pointer"
                    title="Supprimer cette recette"
                  >
                    <app-icon name="trash" class="w-4 h-4" />
                  </button>
                }
              </div>
            </div>
          </div>

          <!-- Corps de la modale -->
          <div class="p-6 sm:p-8 space-y-8">
            @if (visibilityActions(r).length > 0) {
              @defer (on immediate) {
                <app-recipe-visibility-panel [recipe]="r" [titleId]="titleId" />
              }
            }
            @if (r.hiddenAt || isAdmin()) {
              <div class="space-y-3">
                @if (r.hiddenAt) {
                  <app-hidden-notice variant="banner" [forAuthor]="r.canEdit" />
                }
                @if (isAdmin()) {
                  @defer (on immediate) {
                    <app-recipe-moderation [recipe]="r" [describedBy]="titleId" />
                  }
                }
              </div>
            }
            <!-- Grille métadonnées & Synopsis -->
            <div class="grid grid-cols-1 md:grid-cols-3 gap-6">
              <!-- Colonne principale : Métadonnées + Synopsis -->
              <div class="md:col-span-2 space-y-4">
                <div class="flex flex-wrap items-center gap-3 text-xs sm:text-sm font-semibold">
                  <app-rating-badge [rating]="r.rating" />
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
                  <span class="text-xs text-zinc-400 font-medium">Tags :</span>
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
                    aria-label="Retirer un convive"
                    (click)="adjustServings(-1, r.servings)"
                    [disabled]="currentServings() <= 1"
                    class="w-11 h-11 rounded bg-zinc-800 hover:bg-zinc-700 disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center font-bold text-lg"
                  >
                    -
                  </button>
                  <span class="text-base font-bold text-white">
                    {{ servingsLabel(currentServings()) }}
                  </span>
                  <button
                    type="button"
                    aria-label="Ajouter un convive"
                    (click)="adjustServings(1, r.servings)"
                    class="w-11 h-11 rounded bg-zinc-800 hover:bg-zinc-700 flex items-center justify-center font-bold text-lg"
                  >
                    +
                  </button>
                </div>
                <p class="text-[11px] text-zinc-400">
                  Les quantités des ingrédients et des étapes s’ajustent automatiquement pour
                  {{ servingsLabel(currentServings()) }}.
                </p>
              </div>
            </div>

            <!-- Séparateur -->
            <hr class="border-zinc-800" />

            <!-- Ingrédients & Liste de courses -->
            <div class="space-y-4">
              <div class="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                <h3 class="text-lg font-bold text-white flex items-center gap-2">
                  <span aria-hidden="true">🛒</span> Ingrédients & Liste de courses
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
                @for (step of scaledSteps(); track step.order) {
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

            <hr class="border-zinc-800" />

            <!-- Différé : votes et commentaires ne pèsent pas sur le bundle initial. -->
            @defer (on immediate) {
              <app-recipe-feedback [recipe]="r" />
            }

            <app-similar-recipes [recipe]="r" />
          </div>
        </div>
      </div>
    }
  `,
})
export class RecipeDetailModalComponent {
  protected readonly recipeService = inject(RecipeService);
  private readonly confirmations = inject(ConfirmationFacade);
  protected readonly isAdmin = inject(SessionStore).isAdmin;
  protected readonly titleId = 'recipe-detail-title';
  protected readonly servingsLabel = servingsLabel;
  protected readonly visibilityLabel = visibilityLabel;
  protected readonly visibilityActions = visibilityActions;
  protected readonly checkedIngredients = signal<Set<string>>(new Set());

  // Chaque recette ouverte repart de son propre nombre de convives.
  private readonly userServings = linkedSignal<string | undefined, number | null>({
    source: () => this.recipeService.selectedRecipe()?.id,
    computation: () => null,
  });

  protected readonly currentServings = computed<number>(() => {
    const r = this.recipeService.selectedRecipe();
    if (!r) return 4;
    return this.userServings() ?? r.servings;
  });

  private readonly servingsRatio = computed(() => {
    const r = this.recipeService.selectedRecipe();
    return r ? this.currentServings() / (r.servings || 1) : 1;
  });

  protected readonly scaledIngredients = computed(() => {
    const ratio = this.servingsRatio();
    return (this.recipeService.selectedRecipe()?.ingredients ?? []).map((ing) => ({
      ...ing,
      amount: scaleQuantity(ing.amount, ratio),
    }));
  });

  protected readonly scaledSteps = computed(() => {
    const ratio = this.servingsRatio();
    return (this.recipeService.selectedRecipe()?.steps ?? []).map((step) => ({
      ...step,
      instruction: scaleStepText(step.instruction, ratio),
    }));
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

  protected async confirmDelete(recipe: Recipe): Promise<void> {
    if (!(await this.confirmations.ask(recipeDeletionRequest(recipe.title)))) return;
    await this.recipeService.deleteRecipe(recipe.id);
  }

  /** Ferme sur clic du fond lui-même (pas du contenu) ou sur Échap remonté du contenu. */
  protected onBackdropClick(event: Event): void {
    if (event instanceof MouseEvent && event.target !== event.currentTarget) return;
    // Échap dans un dialogue ouvert depuis la fiche ne ferme que ce dialogue.
    if (event.target instanceof Element && event.target.closest('dialog') !== null) return;
    this.recipeService.closeRecipeDetail();
  }
}
