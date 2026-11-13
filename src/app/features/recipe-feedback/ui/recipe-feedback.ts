import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import type { CreateCommentInput } from '../../../core/models/recipe-comment.model';
import type { Recipe } from '../../../core/models/recipe.model';
import { returnUrlQuery, safeReturnUrl } from '../../auth/domain/return-url';
import { SessionStore } from '../../auth/session.store';
import type { CommentChange } from '../domain/comment-change';
import { RecipeCommentsFacade } from '../recipe-comments.facade';
import { RecipeVotesFacade } from '../recipe-votes.facade';
import { CommentForm } from './comment-form';
import { CommentList } from './comment-list';
import { VoteButtons } from './vote-buttons';

@Component({
  selector: 'app-recipe-feedback',
  imports: [RouterLink, VoteButtons, CommentForm, CommentList],
  host: {
    role: 'region',
    'aria-labelledby': 'recipe-feedback-title',
    class: 'block space-y-4',
  },
  template: `
    <h3
      #title
      id="recipe-feedback-title"
      tabindex="-1"
      class="text-lg font-bold text-white focus:outline-none"
    >
      Avis des lecteurs
    </h3>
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
    @if (member()) {
      <!-- Différé : le formulaire tire @angular/forms/signals, hors du bundle initial. -->
      @defer (on immediate) {
        <app-comment-form idPrefix="comment-new" [save]="publishComment" />
      }
    }
    <app-comment-list
      [comments]="comments.rows()"
      [state]="comments.readState()"
      [hasMore]="comments.hasMore()"
      [busy]="comments.busy()"
      [loadMore]="loadMoreComments"
      [edit]="editComment"
      [remove]="removeComment"
      [moderator]="moderator()"
      [moderated]="moderateComment"
      (retry)="comments.retry()"
    />
  `,
})
export class RecipeFeedback {
  readonly recipe = input.required<Recipe>();
  private readonly router = inject(Router);
  private readonly session = inject(SessionStore);
  private readonly injector = inject(Injector);
  private readonly title = viewChild.required<ElementRef<HTMLElement>>('title');

  private readonly recipeId = computed(() => this.recipe().id);
  protected readonly votes = new RecipeVotesFacade(this.recipeId);
  protected readonly comments = new RecipeCommentsFacade(this.recipeId);
  protected readonly visitor = computed(() => this.session.state().status === 'anonymous');
  protected readonly member = computed(() => this.session.state().status === 'authenticated');
  protected readonly moderator = this.session.isAdmin;
  protected readonly loadMoreComments = (): Promise<boolean> => this.comments.loadMore();
  protected readonly publishComment = (comment: CreateCommentInput): Promise<boolean> =>
    this.comments.publish(comment);
  // La ligne qui portait le focus disparaît : le titre de section le reprend.
  protected readonly editComment = async (
    commentId: string,
    comment: CreateCommentInput,
  ): Promise<boolean> => {
    const outcome = await this.comments.edit(commentId, comment);
    if (outcome === 'gone') this.focusTitle();
    return outcome === 'saved';
  };
  protected readonly removeComment = async (commentId: string): Promise<void> => {
    if (await this.comments.remove(commentId)) this.focusTitle();
  };

  protected readonly moderateComment = (change: CommentChange): void => {
    this.comments.apply(change);
    if (change.kind === 'removed') this.focusTitle();
  };

  protected signInQuery(): ReturnType<typeof returnUrlQuery> {
    return returnUrlQuery(safeReturnUrl(this.router.url));
  }

  private focusTitle(): void {
    afterNextRender(
      () => {
        this.title().nativeElement.focus();
      },
      { injector: this.injector },
    );
  }
}
