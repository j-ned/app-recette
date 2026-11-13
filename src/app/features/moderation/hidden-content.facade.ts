import {
  Injectable,
  PendingTasks,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { type Observable, firstValueFrom } from 'rxjs';
import { toAppError } from '../../core/http/http-problem';
import {
  HIDDEN_CONTENT_MAX_PAGE,
  type HiddenContentPage,
} from '../../core/models/moderation.model';
import type { RecipeComment } from '../../core/models/recipe-comment.model';
import type { Recipe } from '../../core/models/recipe.model';
import { NotificationStore } from '../../core/notifications/notification-store';
import { RecipeService } from '../../core/services/recipe.service';
import { RecipeGateway } from '../recipes/domain/gateways/recipe.gateway';
import { type HiddenContentRow, toHiddenContentRow } from './domain/hidden-content-row';
import { ModerationGateway } from './domain/moderation.gateway';
import { MODERATION_NOTICES, moderationFailureNotice } from './moderation-notices';

// Au-delà, le serveur refuse la page : la lecture par fusion y est plafonnée.

type Outcome = 'done' | 'gone' | 'failed';

@Injectable()
export class HiddenContentFacade {
  private readonly gateway = inject(ModerationGateway);
  private readonly recipeGateway = inject(RecipeGateway);
  private readonly recipes = inject(RecipeService);
  private readonly notifications = inject(NotificationStore);
  private readonly pendingTasks = inject(PendingTasks);
  private readonly requestedPage = signal(1);

  private readonly hidden = rxResource({
    params: () => this.requestedPage(),
    stream: ({ params }) => this.gateway.hiddenPage(params),
  });

  // Une nouvelle requête vide la valeur du resource : on garde la page affichée jusqu'à la réponse.
  private readonly shown = linkedSignal<
    HiddenContentPage | undefined,
    HiddenContentPage | undefined
  >({
    source: () => (this.hidden.hasValue() ? this.hidden.value() : undefined),
    computation: (latest, previous) => latest ?? previous?.value,
  });

  readonly listed = computed(() => (this.shown()?.total ?? 0) > 0);
  readonly rows = computed(() => this.shown()?.items.map(toHiddenContentRow) ?? []);
  readonly page = computed(() => this.shown()?.page ?? 1);
  readonly pageCount = computed(() => {
    const shown = this.shown();
    if (shown === undefined) return 1;
    return Math.min(HIDDEN_CONTENT_MAX_PAGE, Math.max(1, Math.ceil(shown.total / shown.pageSize)));
  });
  readonly loading = this.hidden.isLoading;
  readonly summary = computed(() => {
    const shown = this.shown();
    if (shown === undefined || this.loading()) return '';
    if (shown.total === 0) return 'Aucun contenu masqué.';
    return shown.total === 1 ? '1 contenu masqué' : `${String(shown.total)} contenus masqués`;
  });
  readonly readFailed = computed(() => this.hidden.error() !== undefined);
  private readonly actingOn = signal<string | null>(null);
  readonly busyId = this.actingOn.asReadonly();

  private readonly openedFromList = signal(false);

  private readonly reloadAfterFicheClosed = effect(() => {
    if (this.recipes.selectedRecipe() !== null || !untracked(this.openedFromList)) return;
    this.openedFromList.set(false);
    this.hidden.reload();
  });

  /** `false` quand la page demandée sort des bornes : rien n'est relu. */
  goTo(page: number): boolean {
    if (page < 1 || page > this.pageCount() || page === this.requestedPage()) return false;
    this.requestedPage.set(page);
    return true;
  }

  retry(): void {
    this.hidden.reload();
  }

  /** `true` quand la ligne quitte la liste : rétablie, ou disparue entre-temps. */
  async restore(row: HiddenContentRow): Promise<boolean> {
    const command: Observable<Recipe | RecipeComment> =
      row.kind === 'recipe'
        ? this.gateway.restoreRecipe(row.id)
        : this.gateway.restoreComment(row.id);
    const notice =
      row.kind === 'recipe'
        ? MODERATION_NOTICES.recipeRestored
        : MODERATION_NOTICES.commentRestored;
    const outcome = await this.act(row, command, () => {
      this.notifications.notify(notice);
      this.hidden.reload();
    });
    return outcome !== 'failed';
  }

  async open(row: HiddenContentRow): Promise<void> {
    await this.act(row, this.recipeGateway.getById(row.recipeId), (recipe) => {
      this.openedFromList.set(true);
      this.recipes.openRecipeDetail(recipe);
    });
  }

  private async act<T>(
    row: HiddenContentRow,
    command: Observable<T>,
    done: (value: T) => void,
  ): Promise<Outcome> {
    if (this.actingOn() !== null) return 'failed';
    this.actingOn.set(row.id);
    const release = this.pendingTasks.add();
    try {
      done(await firstValueFrom(command));
      return 'done';
    } catch (cause) {
      this.notifications.notify(moderationFailureNotice(cause));
      if (toAppError(cause).kind !== 'not-found') return 'failed';
      this.hidden.reload();
      return 'gone';
    } finally {
      release();
      this.actingOn.set(null);
    }
  }
}
