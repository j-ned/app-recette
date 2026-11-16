import { Injectable, PendingTasks, inject, signal } from '@angular/core';
import { type Observable, firstValueFrom } from 'rxjs';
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
import {
  PUBLISHED_NOTICE,
  copiedNotice,
  reservedNotice,
  visibilityFailureNotice,
} from './visibility-notices';

type Action = Readonly<{
  request: Observable<Recipe>;
  confirmation?: ConfirmationRequest;
  onSuccess: (served: Recipe) => void;
  notice: (served: Recipe) => NoticeMessage;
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
    return this.perform(recipe, {
      ...this.change(recipe, { kind: 'public' }),
      confirmation: publicationRequest(recipe),
      notice: () => PUBLISHED_NOTICE,
    });
  }

  /** `true` une fois la recette réservée au groupe. */
  reserve(recipe: Recipe, groupId: string): Promise<boolean> {
    return this.perform(recipe, {
      ...this.change(recipe, { kind: 'group', groupId }),
      notice: reservedNotice,
    });
  }

  /** `true` une fois la copie créée dans le groupe ; l'originale reste inchangée. */
  copyToGroup(recipe: Recipe, groupId: string): Promise<boolean> {
    return this.perform(recipe, {
      request: this.gateway.copyToGroup(recipe.id, groupId),
      onSuccess: (copy) => {
        this.recipes.addRecipe(copy);
      },
      notice: copiedNotice,
    });
  }

  private change(recipe: Recipe, target: VisibleTo): Pick<Action, 'request' | 'onSuccess'> {
    return {
      request: this.gateway.change(recipe.id, target),
      onSuccess: (updated) => {
        this.recipes.replaceRecipe(updated);
      },
    };
  }

  // Une action en cours, confirmation comprise, ignore les suivantes. La tâche en attente ne couvre
  // que la requête et ses effets : l'attente d'une réponse humaine ne rend pas l'application instable.
  private async perform(
    recipe: Recipe,
    { request, confirmation, onSuccess, notice }: Action,
  ): Promise<boolean> {
    if (this.acting()) return false;
    this.acting.set(true);
    try {
      if (confirmation !== undefined && !(await this.confirmations.ask(confirmation))) return false;
      const release = this.pendingTasks.add();
      try {
        const served = await firstValueFrom(request);
        onSuccess(served);
        this.notifications.notify(notice(served));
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
