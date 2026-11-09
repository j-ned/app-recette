import { Component, computed, inject } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { RecipeService } from '../../../core/services/recipe.service';
import { Recipe } from '../../../core/models/recipe.model';
import { HeroBannerComponent } from '../../../components/hero-banner/hero-banner';
import { RowSliderComponent } from '../../../components/row-slider/row-slider';
import { SessionStore } from '../../auth/session.store';
import { CatalogueSkeleton } from './catalogue-skeleton';
import { EmptyCatalogue } from './empty-catalogue';

@Component({
  selector: 'app-catalog-page',
  imports: [
    RouterLink,
    RouterOutlet,
    HeroBannerComponent,
    RowSliderComponent,
    CatalogueSkeleton,
    EmptyCatalogue,
  ],
  template: `
    @if (recipeService.catalogueUnavailable()) {
      <section class="pt-28 px-4 md:px-12 max-w-3xl mx-auto pb-20 space-y-4 text-center">
        <h1 class="text-2xl sm:text-3xl font-black tracking-tight text-white">
          Catalogue indisponible
        </h1>
        <p class="text-zinc-300">
          Les recettes n’ont pas pu être chargées. Réessayez dans quelques instants.
        </p>
        <button
          type="button"
          (click)="recipeService.reloadCatalogue()"
          [attr.aria-busy]="recipeService.catalogueRetrying()"
          class="inline-flex items-center bg-red-600 hover:bg-red-700 text-white font-bold px-5 py-2.5 rounded-lg text-sm cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Réessayer
        </button>
      </section>
    } @else if (isCustomFiltered()) {
      <div class="pt-24 px-4 md:px-12 max-w-7xl mx-auto space-y-6 pb-20">
        <div
          class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-zinc-800 pb-4"
        >
          <div>
            <h1 class="text-2xl sm:text-3xl font-black tracking-tight text-white">
              @if (recipeService.searchQuery()) {
                Résultats pour «
                <span class="text-red-500">{{ recipeService.searchQuery() }}</span> »
              } @else {
                {{ recipeService.activeCategory() }}
              }
            </h1>
            <p class="text-sm text-zinc-400 mt-1">
              {{ recipeService.filteredRecipes().length }}
              {{
                recipeService.filteredRecipes().length > 1 ? 'recettes trouvées' : 'recette trouvée'
              }}
            </p>
          </div>

          <button
            type="button"
            (click)="recipeService.setActiveCategory('Tous'); recipeService.setSearchQuery('')"
            class="text-xs text-zinc-400 hover:text-white flex items-center gap-1 cursor-pointer"
          >
            ✕ Réinitialiser les filtres
          </button>
        </div>

        @if (recipeService.filteredRecipes().length > 0) {
          <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            @for (recipe of recipeService.filteredRecipes(); track recipe.id) {
              <div
                role="button"
                tabindex="0"
                (click)="recipeService.openRecipeDetail(recipe)"
                (keydown.enter)="recipeService.openRecipeDetail(recipe)"
                (keydown.space)="$event.preventDefault(); recipeService.openRecipeDetail(recipe)"
                class="group relative rounded-lg overflow-hidden bg-zinc-900 border border-zinc-800 hover:border-zinc-500 cursor-pointer transition-all duration-300 hover:scale-105 hover:z-20 hover:shadow-2xl hover:shadow-black"
              >
                <div class="aspect-16/10 w-full overflow-hidden bg-zinc-800">
                  <img
                    [src]="recipe.imageUrl"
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
                </div>

                <div class="p-3 space-y-1.5">
                  <h3
                    class="text-xs sm:text-sm font-bold text-white line-clamp-1 group-hover:text-red-400 transition-colors"
                  >
                    {{ recipe.title }}
                  </h3>
                  <div class="flex items-center justify-between text-[11px] text-zinc-400">
                    <span class="text-green-400 font-semibold"
                      >{{ recipe.matchPercentage }}% Match</span
                    >
                    <span>{{ recipe.prepTimeMinutes + recipe.cookTimeMinutes }} min</span>
                  </div>
                </div>
              </div>
            }
          </div>
        } @else {
          <div class="text-center py-20 space-y-4">
            <div class="text-5xl">🍳</div>
            <h2 class="text-xl font-bold text-zinc-300">
              Aucune recette ne correspond à votre recherche
            </h2>
            <p class="text-sm text-zinc-400 max-w-md mx-auto">
              Essayez un autre mot-clé ou ajoutez votre propre recette avec le bouton « Créer
              Recette ».
            </p>
            <a
              routerLink="/recettes/nouvelle"
              class="inline-flex items-center gap-2 bg-red-600 hover:bg-red-700 text-white font-bold px-5 py-2.5 rounded-lg text-sm transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              + Enregistrer cette recette
            </a>
          </div>
        }
      </div>
    } @else {
      @switch (recipeService.catalogueState().status) {
        @case ('loading') {
          <app-catalogue-skeleton />
        }
        @case ('empty') {
          <app-empty-catalogue [session]="session.state().status" />
        }
        @default {
          <app-hero-banner [recipe]="recipeService.heroRecipe()" />

          <div class="relative z-20 -mt-8 sm:-mt-16 md:-mt-24 space-y-4 sm:space-y-6 pb-20">
            <app-row-slider
              title="Tendances actuelles sur RecetteFlix"
              [recipes]="trendingRecipes()"
            />

            <app-row-slider
              title="Top 10 des recettes aujourd'hui"
              [recipes]="recipeService.top10Recipes()"
              [isTop10]="true"
            />

            <app-row-slider title="Prêt en 20 minutes (Express)" [recipes]="expressRecipes()" />

            @if (recipeService.favoriteRecipes().length > 0) {
              <app-row-slider
                title="Ma Liste (Vos Recettes Favorites)"
                [recipes]="recipeService.favoriteRecipes()"
              />
            }

            <app-row-slider
              title="Les Classiques & Terroir Réconfortant"
              [recipes]="terroirRecipes()"
            />

            <app-row-slider
              title="Saveurs du Monde & Escale Gourmande"
              [recipes]="worldRecipes()"
            />

            <app-row-slider title="Desserts, Pâtisseries & Douceurs" [recipes]="dessertRecipes()" />

            <app-row-slider
              title="Inspirations Végétariennes & Fraîcheur"
              [recipes]="veggieRecipes()"
            />
          </div>
        }
      }
    }
    <router-outlet />
  `,
})
export default class CatalogPage {
  protected readonly recipeService = inject(RecipeService);
  protected readonly session = inject(SessionStore);

  protected readonly isCustomFiltered = computed<boolean>(() => {
    return Boolean(
      this.recipeService.searchQuery() || this.recipeService.activeCategory() !== 'Tous',
    );
  });

  protected readonly trendingRecipes = computed<Recipe[]>(() => {
    return this.recipeService.recipes().filter((r) => r.category === 'Tendances');
  });

  protected readonly expressRecipes = computed<Recipe[]>(() => {
    return this.recipeService
      .recipes()
      .filter(
        (r) => r.category === 'Express (<20m)' || r.prepTimeMinutes + r.cookTimeMinutes <= 20,
      );
  });

  protected readonly terroirRecipes = computed<Recipe[]>(() => {
    return this.recipeService.recipes().filter((r) => r.category === 'Classiques & Terroir');
  });

  protected readonly worldRecipes = computed<Recipe[]>(() => {
    return this.recipeService.recipes().filter((r) => r.category === 'Saveurs du Monde');
  });

  protected readonly dessertRecipes = computed<Recipe[]>(() => {
    return this.recipeService.recipes().filter((r) => r.category === 'Desserts & Douceurs');
  });

  protected readonly veggieRecipes = computed<Recipe[]>(() => {
    return this.recipeService.recipes().filter((r) => r.category === 'Végétarien');
  });
}
