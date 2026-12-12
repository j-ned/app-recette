import { Component, computed, inject, input } from '@angular/core';
import type { Recipe } from '../../../core/models/recipe.model';
import { RecipeService } from '../../../core/services/recipe.service';
import { RatingBadge } from '../../../shared/ui/rating-badge';
import { RecipeFicheLink } from './recipe-fiche-link';
import { PhotoSrcsetPipe, ResizedPhotoPipe } from '../../../shared/images/photo-variants';

@Component({
  selector: 'app-similar-recipes',
  imports: [RatingBadge, RecipeFicheLink, ResizedPhotoPipe, PhotoSrcsetPipe],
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
          <a
            [appRecipeFicheLink]="sim.id"
            (openInPlace)="recipeService.openRecipeDetail(sim)"
            class="group relative block rounded-lg overflow-hidden bg-zinc-950 border border-zinc-800 hover:border-zinc-600 cursor-pointer transition-all hover:scale-105"
          >
            <div class="aspect-16/10 w-full overflow-hidden">
              <img
                [src]="sim.imageUrl | resizedPhoto"
                [attr.srcset]="sim.imageUrl | photoSrcset"
                sizes="(min-width: 640px) 280px, 45vw"
                [alt]="sim.title"
                class="w-full h-full object-cover"
              />
            </div>
            <div class="p-2 space-y-1">
              <h5 class="text-xs font-bold text-white line-clamp-1 group-hover:text-red-400">
                {{ sim.title }}
              </h5>
              <div
                class="flex flex-wrap items-center justify-between gap-x-2 text-[10px] text-zinc-400"
              >
                <app-rating-badge [rating]="sim.rating" class="whitespace-nowrap" />
                <span class="whitespace-nowrap"
                  >{{ sim.prepTimeMinutes + sim.cookTimeMinutes }} min</span
                >
              </div>
            </div>
          </a>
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
