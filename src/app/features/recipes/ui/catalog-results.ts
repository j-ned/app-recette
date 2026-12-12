import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { RecipeService } from '../../../core/services/recipe.service';
import { CatalogFacade } from '../catalog.facade';
import { SessionStore } from '../../auth/session.store';
import { totalMinutes } from '../domain/catalog-filter';
import { foundLabel } from '../domain/catalog-view';
import { HiddenNotice } from '../../../shared/ui/hidden-notice';
import { RatingBadge } from '../../../shared/ui/rating-badge';
import { VisibilityBadge } from '../../../shared/ui/visibility-badge';
import { visibilityLabel } from '../../../shared/ui/visibility-label';
import { NoMatchingRecipes } from './no-matching-recipes';
import { EmptyFavorites } from './empty-favorites';
import { FROM_CATALOGUE_STATE } from '../domain/recipe-link-state';
import { PhotoSrcsetPipe, ResizedPhotoPipe } from '../../../shared/images/photo-variants';

@Component({
  selector: 'app-catalog-results',
  imports: [
    EmptyFavorites,
    HiddenNotice,
    NoMatchingRecipes,
    RatingBadge,
    RouterLink,
    VisibilityBadge,
    ResizedPhotoPipe,
    PhotoSrcsetPipe,
  ],
  host: { class: 'block pt-24 px-4 md:px-12 max-w-7xl mx-auto space-y-6 pb-20' },
  template: `
    <ng-content />
    <div
      class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-zinc-800 pb-4"
    >
      <div>
        <h1 class="text-2xl sm:text-3xl font-black tracking-tight text-white">
          @if (recipeService.searchQuery()) {
            Résultats pour «
            <span class="text-red-500">{{ recipeService.searchQuery() }}</span> »
          } @else if (recipeService.activeCategory() !== 'Tous') {
            {{ recipeService.activeCategory() }}
          } @else {
            Toutes les recettes
          }
        </h1>
        <p class="text-sm text-zinc-400 mt-1">{{ countLabel() }}</p>
      </div>

      @if (catalog.refined()) {
        <button
          type="button"
          (click)="catalog.resetFilters()"
          class="text-xs text-zinc-400 hover:text-white flex items-center gap-1 rounded cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          ✕ Réinitialiser les filtres
        </button>
      }
    </div>

    @if (catalog.results().length > 0) {
      <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
        @for (recipe of catalog.results(); track recipe.id) {
          <a
            [routerLink]="['/recettes', recipe.id]"
            [state]="fromCatalogue"
            class="group relative block rounded-lg overflow-hidden bg-zinc-900 border border-zinc-800 hover:border-zinc-500 cursor-pointer transition-all duration-300 hover:scale-105 hover:z-20 hover:shadow-2xl hover:shadow-black"
          >
            <div class="relative aspect-16/10 w-full overflow-hidden bg-zinc-800">
              <img
                [src]="recipe.imageUrl | resizedPhoto"
                [attr.srcset]="recipe.imageUrl | photoSrcset"
                sizes="(min-width: 1024px) 20vw, (min-width: 768px) 25vw, (min-width: 640px) 33vw, 50vw"
                [alt]="recipe.title"
                loading="lazy"
                class="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110"
              />
              <div
                class="absolute inset-0 bg-gradient-to-t from-zinc-950 via-transparent to-transparent"
              ></div>
              <span
                class="absolute top-2 left-2 bg-black/70 text-white text-[10px] font-bold px-1.5 py-0.5 rounded"
              >
                {{ recipe.category }}
              </span>
              @if (recipe.hiddenAt) {
                <app-hidden-notice variant="badge" class="absolute top-2 right-2" />
              }
            </div>

            <div class="p-3 space-y-1.5">
              <h3
                class="text-xs sm:text-sm font-bold text-white line-clamp-1 group-hover:text-red-400 transition-colors"
              >
                {{ recipe.title }}
              </h3>
              @if (visibilityLabel(recipe.visibility, { showPublic: false }); as label) {
                <app-visibility-badge [label]="label" class="relative" />
              }
              <div
                class="flex flex-wrap items-center justify-between gap-x-2 text-[11px] text-zinc-400"
              >
                <app-rating-badge [rating]="recipe.rating" class="whitespace-nowrap" />
                <span class="whitespace-nowrap">{{ totalMinutes(recipe) }} min</span>
              </div>
            </div>
          </a>
        }
      </div>
    } @else if (nothingSaved()) {
      <app-empty-favorites (browse)="recipeService.setActiveCategory('Tous')" />
    } @else {
      <app-no-matching-recipes
        [searching]="recipeService.searchQuery() !== ''"
        [canCreate]="session.isAuthenticated()"
        [canResetFilters]="catalog.activeCriteriaCount() > 0"
        [profileName]="catalog.profileFilter()?.name ?? null"
        (resetFilters)="catalog.resetFilters()"
        (removeProfile)="catalog.clearProfile()"
      />
    }
  `,
})
export class CatalogResults {
  protected readonly recipeService = inject(RecipeService);
  protected readonly catalog = inject(CatalogFacade);
  protected readonly session = inject(SessionStore);

  // Liste vide faute d'ajout, et non parce qu'une recherche, un critère ou le profil la filtre.
  protected readonly nothingSaved = computed(
    () =>
      this.recipeService.activeCategory() === 'Ma Liste' &&
      this.recipeService.favoriteRecipes().length === 0,
  );

  protected readonly countLabel = computed(() => foundLabel(this.catalog.results().length));
  protected readonly totalMinutes = totalMinutes;
  protected readonly visibilityLabel = visibilityLabel;
  protected readonly fromCatalogue = FROM_CATALOGUE_STATE;
}
