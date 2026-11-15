import {
  type ResourceRef,
  type Signal,
  type WritableSignal,
  computed,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { failureNotice } from '../../core/http/failure-message';
import type { GroupRecipePage, Recipe } from '../../core/models/recipe.model';
import { NotificationStore } from '../../core/notifications/notification-store';
import { RecipeService } from '../../core/services/recipe.service';
import { type GroupRecipeCard, toGroupRecipeCard } from './domain/group-recipe-card';
import { GroupsGateway } from './domain/groups.gateway';

export type GroupRecipesState = 'loading' | 'failed' | 'empty' | 'ready';

export class GroupRecipesFacade {
  private readonly gateway = inject(GroupsGateway);
  private readonly notifications = inject(NotificationStore);
  private readonly recipeService = inject(RecipeService);

  private readonly groupId: Signal<string>;
  private readonly firstPage: ResourceRef<GroupRecipePage | undefined>;
  private readonly loaded: WritableSignal<readonly Recipe[]>;
  private readonly cursor: WritableSignal<string | null>;
  private readonly loadingMore = signal(false);

  readonly cards: Signal<readonly GroupRecipeCard[]>;
  readonly hasMore: Signal<boolean>;
  readonly state: Signal<GroupRecipesState>;

  /** `revision` : chaque nouvelle valeur relit le groupe depuis sa première page. */
  constructor(groupId: Signal<string>, revision: Signal<number>) {
    this.groupId = groupId;
    this.firstPage = rxResource({
      params: () => ({ groupId: groupId(), revision: revision() }),
      stream: ({ params }) => this.gateway.recipes(params.groupId, null),
    });
    const firstPage = this.firstPage;
    this.loaded = linkedSignal(() => (firstPage.hasValue() ? firstPage.value().items : []));
    this.cursor = linkedSignal(() => (firstPage.hasValue() ? firstPage.value().nextCursor : null));
    this.cards = computed(() => this.loaded().map(toGroupRecipeCard));
    this.hasMore = computed(() => this.cursor() !== null);
    this.state = computed(() => {
      if (firstPage.error() !== undefined) return 'failed';
      if (!firstPage.hasValue()) return 'loading';
      return this.loaded().length === 0 ? 'empty' : 'ready';
    });
  }

  retry(): void {
    this.firstPage.reload();
  }

  open(recipeId: string): void {
    const recipe = this.loaded().find(({ id }) => id === recipeId);
    if (recipe !== undefined) this.recipeService.openRecipeDetail(recipe);
  }

  /** `true` quand des recettes ont été ajoutées à la fin de la liste. */
  async loadMore(): Promise<boolean> {
    const groupId = this.groupId();
    const cursor = this.cursor();
    if (cursor === null || this.loadingMore()) return false;
    this.loadingMore.set(true);
    try {
      const page = await firstValueFrom(this.gateway.recipes(groupId, cursor));
      if (this.groupId() !== groupId || this.cursor() !== cursor) return false;
      this.loaded.update((shown) => [...shown, ...page.items]);
      this.cursor.set(page.nextCursor);
      return page.items.length > 0;
    } catch (cause) {
      if (this.groupId() === groupId) this.notifications.notify(failureNotice(cause));
      return false;
    } finally {
      this.loadingMore.set(false);
    }
  }
}
