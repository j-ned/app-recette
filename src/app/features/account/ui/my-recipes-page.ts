import { Component, inject, linkedSignal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import type { MyRecipes } from '../../../core/models/account.model';
import type { Recipe } from '../../../core/models/recipe.model';
import { ConfirmationFacade } from '../../../core/dialogs/confirmation.facade';
import { RecipeService } from '../../../core/services/recipe.service';
import { HiddenNotice } from '../../../shared/ui/hidden-notice';
import { RecipeFicheLink } from '../../recipes/ui/recipe-fiche-link';
import { VisibilityBadge } from '../../../shared/ui/visibility-badge';
import { visibilityLabel } from '../../../shared/ui/visibility-label';
import { SessionStore } from '../../auth/session.store';
import { recipeDeletionRequest } from '../../recipes/domain/recipe-deletion';
import { AccountGateway } from '../domain/account.gateway';
import { FocusOnArrival } from './focus-on-arrival';
import { PhotoSrcsetPipe, ResizedPhotoPipe } from '../../../shared/images/photo-variants';

@Component({
  selector: 'app-my-recipes-page',
  imports: [
    RouterLink,
    FocusOnArrival,
    HiddenNotice,
    RecipeFicheLink,
    VisibilityBadge,
    ResizedPhotoPipe,
    PhotoSrcsetPipe,
  ],
  template: `
    <section aria-labelledby="my-recipes-title" class="space-y-6">
      <h2
        id="my-recipes-title"
        appFocusOnArrival
        class="text-xl font-bold text-white focus:outline-none"
      >
        Mes recettes
      </h2>

      @if (myRecipes.error()) {
        <p
          role="alert"
          class="rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm text-red-100"
        >
          Impossible de charger vos recettes.
        </p>
        <button
          type="button"
          (click)="myRecipes.reload()"
          class="rounded-md bg-zinc-800 px-4 py-2 text-sm font-semibold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Réessayer
        </button>
      } @else if (shownPage(); as page) {
        @if (page.recipes.length === 0) {
          <p class="text-zinc-300">Vous n’avez encore publié aucune recette.</p>
          <a
            routerLink="/recettes/nouvelle"
            class="inline-block rounded-md bg-red-600 px-4 py-2.5 font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Créer ma première recette
          </a>
        } @else {
          <ul class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            @for (recipe of page.recipes; track recipe.id; let i = $index) {
              <li
                class="flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-zinc-900/60"
              >
                <img
                  [src]="recipe.imageUrl | resizedPhoto"
                  [attr.srcset]="recipe.imageUrl | photoSrcset"
                  sizes="(min-width: 1280px) 33vw, (min-width: 640px) 50vw, 100vw"
                  alt=""
                  [loading]="i < 3 ? 'eager' : 'lazy'"
                  decoding="async"
                  class="aspect-video w-full bg-zinc-800 object-cover"
                />
                <div class="flex flex-1 items-start justify-between gap-3 p-4">
                  <div class="min-w-0 space-y-2">
                    @if (recipe.hiddenAt) {
                      <app-hidden-notice variant="badge" />
                    }
                    <h3 class="text-base font-semibold text-white">
                      <a
                        [appRecipeFicheLink]="recipe.id"
                        (openInPlace)="open(recipe)"
                        class="cursor-pointer text-left line-clamp-2 rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                      >
                        {{ recipe.title }}
                      </a>
                    </h3>
                    @if (visibilityLabel(recipe.visibility, { showPublic: true }); as label) {
                      <app-visibility-badge [label]="label" />
                    }
                  </div>
                  @if (recipe.canEdit) {
                    <button
                      type="button"
                      (click)="remove(recipe)"
                      class="shrink-0 rounded-lg border border-zinc-500 px-3 py-1.5 text-sm text-zinc-200 cursor-pointer hover:border-red-400 hover:text-red-300 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                    >
                      Supprimer <span class="sr-only">{{ recipe.title }}</span>
                    </button>
                  }
                </div>
              </li>
            }
          </ul>
          @if (page.hasMore) {
            <p class="text-sm text-zinc-400">
              Seules vos 100 recettes les plus récentes sont affichées.
            </p>
          }
        }
      }
    </section>
  `,
})
export default class MyRecipesPage {
  private readonly gateway = inject(AccountGateway);
  private readonly session = inject(SessionStore);
  private readonly recipeService = inject(RecipeService);
  private readonly confirmations = inject(ConfirmationFacade);

  protected readonly visibilityLabel = visibilityLabel;

  protected readonly myRecipes = rxResource({
    params: () => this.session.user()?.id,
    stream: () => this.gateway.myRecipes(),
  });

  // La fiche ouverte depuis la liste reçoit la version à jour d'une recette changée (visibilité) :
  // la liste la garde jusqu'à sa prochaine lecture.
  protected readonly shownPage = linkedSignal<
    Readonly<{ page: MyRecipes | null; opened: Recipe | null }>,
    MyRecipes | null
  >({
    source: () => ({
      page: this.myRecipes.hasValue() ? this.myRecipes.value() : null,
      opened: this.recipeService.selectedRecipe(),
    }),
    computation: ({ page, opened }, previous) => {
      const shown = previous?.source.page === page ? previous.value : page;
      if (shown === null || opened === null) return shown;
      return {
        ...shown,
        recipes: shown.recipes.map((recipe) => (recipe.id === opened.id ? opened : recipe)),
      };
    },
  });

  protected open(recipe: Recipe): void {
    this.recipeService.openRecipeDetail(recipe);
  }

  protected async remove(recipe: Recipe): Promise<void> {
    if (!(await this.confirmations.ask(recipeDeletionRequest(recipe.title)))) return;
    if (await this.recipeService.deleteRecipe(recipe.id)) this.myRecipes.reload();
  }
}
