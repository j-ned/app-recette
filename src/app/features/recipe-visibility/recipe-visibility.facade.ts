import { Injectable, PendingTasks, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ConfirmationFacade } from '../../core/dialogs/confirmation.facade';
import type { ConfirmationRequest } from '../../core/dialogs/confirmation-request';
import { toAppError } from '../../core/http/http-problem';
import type { Recipe } from '../../core/models/recipe.model';
import type { VisibleTo } from '../../core/models/recipe-visibility.model';
import type { NoticeMessage } from '../../core/notifications/notice';
import { NotificationStore } from '../../core/notifications/notification-store';
import { RecipeService } from '../../core/services/recipe.service';
import { publicationRequest } from './domain/visibility-confirmations';
import { RecipeVisibilityGateway } from './domain/recipe-visibility.gateway';
import { PUBLISHED_NOTICE, reservedNotice, visibilityFailureNotice } from './visibility-notices';

type Change = Readonly<{
  target: VisibleTo;
  confirmation?: ConfirmationRequest;
  notice: (updated: Recipe) => NoticeMessage;
}>;

@Injectable()
export class RecipeVisibilityFacade {
  private readonly gateway = inject(RecipeVisibilityGateway);
  private readonly recipes = inject(RecipeService);
  private readonly notifications = inject(NotificationStore);
  private readonly confirmations = inject(ConfirmationFacade);
  private readonly pendingTasks = inject(PendingTasks);
  private readonly acting = signal(false);

  /** `true` une fois la recette publique. */
  publish(recipe: Recipe): Promise<boolean> {
    return this.change(recipe, {
      target: { kind: 'public' },
      confirmation: publicationRequest(recipe),
      notice: () => PUBLISHED_NOTICE,
    });
  }

  /** `true` une fois la recette réservée au groupe. */
  reserve(recipe: Recipe, groupId: string): Promise<boolean> {
    return this.change(recipe, { target: { kind: 'group', groupId }, notice: reservedNotice });
  }

  // Un changement en cours, confirmation comprise, ignore les suivants. La tâche en attente ne couvre
  // que la requête et ses effets : l'attente d'une réponse humaine ne rend pas l'application instable.
  private async change(recipe: Recipe, { target, confirmation, notice }: Change): Promise<boolean> {
    if (this.acting()) return false;
    this.acting.set(true);
    try {
      if (confirmation !== undefined && !(await this.confirmations.ask(confirmation))) return false;
      const release = this.pendingTasks.add();
      try {
        const updated = await firstValueFrom(this.gateway.change(recipe.id, target));
        this.recipes.replaceRecipe(updated);
        this.notifications.notify(notice(updated));
        return true;
      } catch (cause) {
        this.notifications.notify(visibilityFailureNotice(cause));
        if (toAppError(cause).kind === 'not-found') this.recipes.forgetRecipe(recipe.id);
        return false;
      } finally {
        release();
      }
    } finally {
      this.acting.set(false);
    }
  }
}
