import { Injectable, PendingTasks, inject, signal } from '@angular/core';
import { type Observable, firstValueFrom } from 'rxjs';
import { ConfirmationFacade } from '../../core/dialogs/confirmation.facade';
import type { ConfirmationRequest } from '../../core/dialogs/confirmation-request';
import { toAppError } from '../../core/http/http-problem';
import type { Recipe } from '../../core/models/recipe.model';
import { NotificationStore } from '../../core/notifications/notification-store';
import { RecipeService } from '../../core/services/recipe.service';
import type { CommentChange } from '../recipe-feedback/domain/comment-change';
import { commentDeletionRequest } from '../recipe-feedback/domain/comment-deletion';
import type { CommentRow } from '../recipe-feedback/domain/comment-row';
import { recipeDeletionRequest } from '../recipes/domain/recipe-deletion';
import { MODERATION_NOTICES, moderationFailureNotice } from './moderation-notices';
import { ModerationGateway } from './domain/moderation.gateway';

type Action<T> = Readonly<{
  command: Observable<T>;
  confirmation?: ConfirmationRequest;
  done: (value: T) => void;
  /** Le contenu n'existe plus côté serveur. */
  gone: () => void;
}>;

@Injectable()
export class ModerationFacade {
  private readonly gateway = inject(ModerationGateway);
  private readonly recipes = inject(RecipeService);
  private readonly notifications = inject(NotificationStore);
  private readonly confirmations = inject(ConfirmationFacade);
  private readonly pendingTasks = inject(PendingTasks);
  private readonly acting = signal(false);

  toggleRecipe(recipe: Recipe): Promise<void> {
    const restoring = recipe.hiddenAt !== null;
    return this.perform({
      command: restoring
        ? this.gateway.restoreRecipe(recipe.id)
        : this.gateway.hideRecipe(recipe.id),
      done: (updated) => {
        this.recipes.replaceRecipe(updated);
        this.notifications.notify(
          restoring ? MODERATION_NOTICES.recipeRestored : MODERATION_NOTICES.recipeHidden,
        );
      },
      gone: () => {
        this.recipes.forgetRecipe(recipe.id);
      },
    });
  }

  deleteRecipe(recipe: Recipe): Promise<void> {
    return this.perform({
      command: this.gateway.deleteRecipe(recipe.id),
      confirmation: recipeDeletionRequest(recipe.title),
      done: () => {
        this.recipes.forgetRecipe(recipe.id);
        this.notifications.notify(MODERATION_NOTICES.recipeDeleted);
      },
      gone: () => {
        this.recipes.forgetRecipe(recipe.id);
      },
    });
  }

  /** `changed` n'est appelé que si la ligne affichée doit changer. */
  toggleComment(row: CommentRow, changed: (change: CommentChange) => void): Promise<void> {
    return this.perform({
      command: row.hidden ? this.gateway.restoreComment(row.id) : this.gateway.hideComment(row.id),
      done: (comment) => {
        changed({ kind: 'replaced', comment });
        this.notifications.notify(
          row.hidden ? MODERATION_NOTICES.commentRestored : MODERATION_NOTICES.commentHidden,
        );
      },
      gone: () => {
        changed({ kind: 'removed', id: row.id });
      },
    });
  }

  deleteComment(row: CommentRow, changed: (change: CommentChange) => void): Promise<void> {
    const removed = () => {
      changed({ kind: 'removed', id: row.id });
    };
    return this.perform({
      command: this.gateway.deleteComment(row.id),
      confirmation: commentDeletionRequest(row),
      done: () => {
        removed();
        this.notifications.notify(MODERATION_NOTICES.commentDeleted);
      },
      gone: removed,
    });
  }

  // Une action en cours, confirmation comprise, ignore les suivantes. La tâche en attente ne couvre
  // que la requête et ses effets : l'attente d'une réponse humaine ne rend pas l'application instable.
  private async perform<T>({ command, confirmation, done, gone }: Action<T>): Promise<void> {
    if (this.acting()) return;
    this.acting.set(true);
    try {
      if (confirmation !== undefined && !(await this.confirmations.ask(confirmation))) return;
      const release = this.pendingTasks.add();
      try {
        done(await firstValueFrom(command));
      } catch (cause) {
        this.notifications.notify(moderationFailureNotice(cause));
        if (toAppError(cause).kind === 'not-found') gone();
      } finally {
        release();
      }
    } finally {
      this.acting.set(false);
    }
  }
}
