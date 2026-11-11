import { Component, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import type { Recipe } from '../../../core/models/recipe.model';
import { returnUrlQuery, safeReturnUrl } from '../../auth/domain/return-url';
import { SessionStore } from '../../auth/session.store';
import { RecipeCommentsFacade } from '../recipe-comments.facade';
import { RecipeVotesFacade } from '../recipe-votes.facade';
import { CommentList } from './comment-list';
import { VoteButtons } from './vote-buttons';

@Component({
  selector: 'app-recipe-feedback',
  imports: [RouterLink, VoteButtons, CommentList],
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
    @if (visitor()) {
      <p class="text-sm">
        <a
          routerLink="/connexion"
          [queryParams]="signInQuery()"
          class="font-semibold text-white underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >Se connecter pour commenter</a
        >
      </p>
    }
    <app-comment-list
      [comments]="comments.rows()"
      [state]="comments.readState()"
      [hasMore]="comments.hasMore()"
      [busy]="comments.busy()"
      [loadMore]="loadMoreComments"
      (retry)="comments.retry()"
    />
  `,
})
export class RecipeFeedback {
  readonly recipe = input.required<Recipe>();
  private readonly router = inject(Router);
  private readonly session = inject(SessionStore);

  private readonly recipeId = computed(() => this.recipe().id);
  protected readonly votes = new RecipeVotesFacade(this.recipeId);
  protected readonly comments = new RecipeCommentsFacade(this.recipeId);
  protected readonly visitor = computed(() => this.session.state().status === 'anonymous');
  protected readonly loadMoreComments = (): Promise<boolean> => this.comments.loadMore();

  protected signInQuery(): ReturnType<typeof returnUrlQuery> {
    return returnUrlQuery(safeReturnUrl(this.router.url));
  }
}
