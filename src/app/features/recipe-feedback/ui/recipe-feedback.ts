import { Component, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import type { Recipe } from '../../../core/models/recipe.model';
import { returnUrlQuery, safeReturnUrl } from '../../auth/domain/return-url';
import { RecipeVotesFacade } from '../recipe-votes.facade';
import { VoteButtons } from './vote-buttons';

@Component({
  selector: 'app-recipe-feedback',
  imports: [RouterLink, VoteButtons],
  host: {
    role: 'region',
    'aria-labelledby': 'recipe-feedback-title',
    class: 'block space-y-4',
  },
  template: `
    <h3 id="recipe-feedback-title" class="text-lg font-bold text-white">Avis des lecteurs</h3>
    @if (votes.tally(); as tally) {
      <app-vote-buttons [tally]="tally" (voted)="votes.vote($event)" />
    }
    <p role="status" class="sr-only">{{ votes.status() }}</p>
    @if (votes.signInHint()) {
      <p class="text-sm text-zinc-300">
        Connectez-vous pour voter.
        <a
          routerLink="/connexion"
          [queryParams]="signInQuery()"
          class="font-semibold text-white underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >Se connecter</a
        >
      </p>
    }
  `,
})
export class RecipeFeedback {
  readonly recipe = input.required<Recipe>();
  private readonly router = inject(Router);

  protected readonly votes = new RecipeVotesFacade(computed(() => this.recipe().id));

  protected signInQuery(): ReturnType<typeof returnUrlQuery> {
    return returnUrlQuery(safeReturnUrl(this.router.url));
  }
}
