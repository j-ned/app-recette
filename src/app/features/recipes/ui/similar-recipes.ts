import { Component, computed, inject, input } from '@angular/core';
import type { Recipe } from '../../../core/models/recipe.model';
import { RecipeService } from '../../../core/services/recipe.service';

@Component({
  selector: 'app-similar-recipes',
  host: {
    class: 'space-y-4 pt-4 border-t border-zinc-800',
    '[class.block]': 'similarRecipes().length > 0',
    '[class.hidden]': 'similarRecipes().length === 0',
  },
  template: `
    @if (similarRecipes().length > 0) {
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
              <img [src]="sim.imageUrl" [alt]="sim.title" class="w-full h-full object-cover" />
            </div>
            <div class="p-2 space-y-1">
              <h5 class="text-xs font-bold text-white line-clamp-1 group-hover:text-red-400">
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
    }
  `,
})
export class SimilarRecipes {
  readonly recipe = input.required<Recipe>();

  protected readonly recipeService = inject(RecipeService);

  protected readonly similarRecipes = computed<readonly Recipe[]>(() => {
    const current = this.recipe();
    return this.recipeService
      .recipes()
      .filter((r) => r.id !== current.id && r.category === current.category)
      .slice(0, 3);
  });
}
