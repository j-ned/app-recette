import { Component, inject, input } from '@angular/core';
import type { Recipe } from '../../../core/models/recipe.model';
import { HttpModerationGateway } from '../infra/http-moderation.gateway';
import { ModerationFacade } from '../moderation.facade';
import { ModerationGateway } from '../domain/moderation.gateway';

@Component({
  selector: 'app-recipe-moderation',
  providers: [ModerationFacade, { provide: ModerationGateway, useClass: HttpModerationGateway }],
  host: { role: 'group', 'aria-label': 'Modération', class: 'flex flex-wrap gap-3' },
  template: `
    <button
      type="button"
      (click)="moderation.toggleRecipe(recipe())"
      [attr.aria-describedby]="describedBy()"
      [class]="actionClass"
    >
      {{ recipe().hiddenAt === null ? 'Masquer' : 'Rétablir' }}
    </button>
    @if (!recipe().canEdit) {
      <button
        type="button"
        (click)="moderation.deleteRecipe(recipe())"
        [attr.aria-describedby]="describedBy()"
        [class]="actionClass"
      >
        Supprimer
      </button>
    }
  `,
})
export class RecipeModeration {
  readonly recipe = input.required<Recipe>();
  /** Id de l'élément qui nomme la recette, lu par les lecteurs d'écran avec chaque action. */
  readonly describedBy = input.required<string>();
  protected readonly moderation = inject(ModerationFacade);

  protected readonly actionClass =
    'cursor-pointer rounded-md bg-zinc-800 px-4 py-2 text-sm font-semibold text-zinc-200 transition-colors hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';
}
