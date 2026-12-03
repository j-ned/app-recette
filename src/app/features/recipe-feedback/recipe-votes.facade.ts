import { type Signal, type WritableSignal, inject, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { failureNotice } from '../../core/http/failure-message';
import type { VoteTally, VoteValue } from '../../core/models/recipe-vote.model';
import { NotificationStore } from '../../core/notifications/notification-store';
import { RecipeService } from '../../core/services/recipe.service';
import { SessionStore } from '../auth/session.store';
import { nextVote, withVote } from './domain/vote-tally';
import { VotesGateway } from './domain/votes.gateway';

const acknowledgement = (mine: VoteValue | null): string => {
  switch (mine) {
    case 1:
      return 'Vous aimez cette recette.';
    case -1:
      return 'Vous n’aimez pas cette recette.';
    case null:
      return 'Vote retiré.';
  }
};

export class RecipeVotesFacade {
  private readonly gateway = inject(VotesGateway);
  private readonly session = inject(SessionStore);
  private readonly notifications = inject(NotificationStore);
  private readonly recipes = inject(RecipeService);

  private readonly recipeId: Signal<string>;
  private readonly current: WritableSignal<VoteTally | null>;
  private readonly announced = signal('');
  private readonly hinted = signal(false);
  private writing = false;

  readonly tally: Signal<VoteTally | null>;
  readonly status = this.announced.asReadonly();
  readonly signInHint = this.hinted.asReadonly();

  constructor(recipeId: Signal<string>) {
    this.recipeId = recipeId;
    const served = rxResource({
      params: () =>
        this.session.state().status === 'loading'
          ? undefined
          : { recipeId: recipeId(), viewer: this.session.viewerKey() },
      stream: ({ params }) => this.gateway.tally(params.recipeId),
    });
    this.current = linkedSignal(() => (served.hasValue() ? served.value() : null));
    this.tally = this.current.asReadonly();
  }

  async vote(clicked: VoteValue): Promise<void> {
    const before = this.current();
    if (before === null || this.writing) return;
    if (!this.session.isAuthenticated()) {
      this.hinted.set(true);
      return;
    }
    const recipeId = this.recipeId();
    const next = nextVote(before.mine, clicked);
    this.writing = true;
    this.announced.set('');
    this.current.set(withVote(before, next));
    let confirmed: VoteTally;
    try {
      confirmed = await firstValueFrom(
        next === null ? this.gateway.retract(recipeId) : this.gateway.cast(recipeId, next),
      );
    } catch (cause) {
      if (this.recipeId() === recipeId) this.current.set(before);
      this.notifications.notify(failureNotice(cause));
      return;
    } finally {
      this.writing = false;
    }
    this.recipes.applyRating(recipeId, confirmed.rating);
    if (this.recipeId() !== recipeId) return;
    this.current.set(confirmed);
    this.announced.set(acknowledgement(confirmed.mine));
  }
}
