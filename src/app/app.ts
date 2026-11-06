import { Component, computed, inject } from '@angular/core';
import { RecipeService } from './core/services/recipe.service';
import { Recipe } from './core/models/recipe.model';
import { NavbarComponent } from './components/navbar/navbar';
import { HeroBannerComponent } from './components/hero-banner/hero-banner';
import { RowSliderComponent } from './components/row-slider/row-slider';
import { RecipeDetailModalComponent } from './components/recipe-detail-modal/recipe-detail-modal';
import { CookingModeComponent } from './components/cooking-mode/cooking-mode';
import { AddRecipeModalComponent } from './components/add-recipe-modal/add-recipe-modal';

@Component({
  selector: 'app-root',
  imports: [
    NavbarComponent,
    HeroBannerComponent,
    RowSliderComponent,
    RecipeDetailModalComponent,
    CookingModeComponent,
    AddRecipeModalComponent,
  ],
  templateUrl: './app.html',
})
export class App {
  protected readonly recipeService = inject(RecipeService);

  // Computed rows for the catalog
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
