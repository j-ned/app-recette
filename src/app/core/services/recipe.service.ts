import { Injectable, ResourceStatus, computed, inject, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Observable, firstValueFrom, map, tap } from 'rxjs';
import { CreateRecipeInput, Recipe, RecipeCategory } from '../models/recipe.model';
import { SoundService } from './sound.service';
import { NotificationStore } from '../notifications/notification-store';
import { failureNotice } from '../http/failure-message';
import { RecipeGateway } from '../../features/recipes/domain/gateways/recipe.gateway';
import { SessionStore } from '../../features/auth/session.store';
import { FavoritesStore } from '../../features/favorites/favorites.store';
import type { NoticeMessage } from '../notifications/notice';

type CatalogueState =
  | { readonly status: 'loading' }
  | { readonly status: 'unavailable' }
  | { readonly status: 'empty' }
  | { readonly status: 'ready' };

const counted = (count: number, noun: string): string =>
  `${String(count)} ${noun}${count > 1 ? 's' : ''}`;

const createdNotice = ({ title }: Recipe): NoticeMessage => ({
  kind: 'success',
  text: `Recette « ${title} » ajoutée au catalogue.`,
});

const DELETED_NOTICE: NoticeMessage = { kind: 'success', text: 'Recette supprimée.' };

const importedNotice = ({ title, ingredients, steps }: CreateRecipeInput): NoticeMessage => ({
  kind: 'success',
  text: `Recette « ${title} » importée : ${counted(ingredients.length, 'ingrédient')}, ${counted(steps.length, 'étape')}. Vérifiez-la puis enregistrez-la.`,
});

@Injectable({
  providedIn: 'root',
})
export class RecipeService {
  private readonly gateway = inject(RecipeGateway);
  private readonly sound = inject(SoundService);
  private readonly notifications = inject(NotificationStore);
  private readonly session = inject(SessionStore);
  private readonly favorites = inject(FavoritesStore);

  // Le catalogue dit qui peut éditer : il attend de connaître le lecteur et se recharge quand il change.
  private readonly catalogue = rxResource({
    params: () =>
      this.session.state().status === 'loading' ? undefined : this.session.viewerKey(),
    stream: () => this.gateway.getAll(),
  });
  private readonly searchSignal = signal<string>('');
  private readonly activeCategorySignal = signal<string>('Tous');
  private readonly selectedRecipeSignal = signal<Recipe | null>(null);
  private readonly cookingModeRecipeSignal = signal<Recipe | null>(null);

  // Readonly exposures
  readonly recipes = computed<Recipe[]>(() =>
    this.catalogue.hasValue() ? this.catalogue.value() : [],
  );
  // Un rechargement après échec garde l'état d'erreur affiché jusqu'à la nouvelle issue.
  private readonly lastOutcome = linkedSignal<ResourceStatus, 'loaded' | 'failed' | null>({
    source: () => this.catalogue.status(),
    computation: (status, previous) => {
      if (status === 'error') return 'failed';
      if (status === 'resolved' || status === 'local') return 'loaded';
      return previous?.value ?? null;
    },
  });
  readonly catalogueUnavailable = computed(() => this.lastOutcome() === 'failed');
  readonly catalogueRetrying = computed(
    () => this.catalogueUnavailable() && this.catalogue.isLoading(),
  );
  readonly catalogueState = computed<CatalogueState>(() => {
    if (this.catalogueUnavailable()) return { status: 'unavailable' };
    if (this.catalogue.isLoading() || !this.catalogue.hasValue()) return { status: 'loading' };
    return this.catalogue.value().length === 0 ? { status: 'empty' } : { status: 'ready' };
  });
  readonly searchQuery = this.searchSignal.asReadonly();
  readonly activeCategory = this.activeCategorySignal.asReadonly();
  readonly selectedRecipe = this.selectedRecipeSignal.asReadonly();
  readonly cookingModeRecipe = this.cookingModeRecipeSignal.asReadonly();

  // Categories list
  readonly categories: readonly RecipeCategory[] = [
    'Tendances',
    'Express (<20m)',
    'Classiques & Terroir',
    'Saveurs du Monde',
    'Desserts & Douceurs',
    'Végétarien',
  ] as const;

  // Computed: Hero Banner recipe
  readonly heroRecipe = computed<Recipe | null>(() => {
    const list = this.recipes();
    const favorites = this.favorites.ids();
    return (
      list.find((r) => favorites.has(r.id) && r.bannerUrl) ??
      list.find((r) => r.bannerUrl) ??
      list.at(0) ??
      null
    );
  });

  // Computed: Filtered list by search and/or category tab
  readonly filteredRecipes = computed<Recipe[]>(() => {
    const query = this.searchSignal().trim().toLowerCase();
    const cat = this.activeCategorySignal();
    let list = this.recipes();

    if (cat === 'Ma Liste') {
      const favorites = this.favorites.ids();
      list = list.filter((r) => favorites.has(r.id));
    } else if (cat !== 'Tous') {
      list = list.filter((r) => r.category === cat);
    }

    if (query) {
      list = list.filter(
        (r) =>
          r.title.toLowerCase().includes(query) ||
          r.synopsis.toLowerCase().includes(query) ||
          r.category.toLowerCase().includes(query) ||
          r.tags.some((t) => t.toLowerCase().includes(query)) ||
          r.ingredients.some((i) => i.name.toLowerCase().includes(query)),
      );
    }

    return list;
  });

  // Computed: Top 10 recipes for the Netflix top 10 row
  readonly top10Recipes = computed<Recipe[]>(() => {
    return [...this.recipes()].sort((a, b) => b.matchPercentage - a.matchPercentage).slice(0, 10);
  });

  // Computed: My List (Favorites)
  readonly favoriteRecipes = computed<Recipe[]>(() => {
    const favorites = this.favorites.ids();
    return this.recipes().filter((r) => favorites.has(r.id));
  });

  reloadCatalogue(): void {
    this.catalogue.reload();
  }

  setSearchQuery(query: string): void {
    this.searchSignal.set(query);
  }

  setActiveCategory(category: string): void {
    this.activeCategorySignal.set(category);
  }

  openRecipeDetail(recipe: Recipe): void {
    this.selectedRecipeSignal.set(recipe);
  }

  closeRecipeDetail(): void {
    this.selectedRecipeSignal.set(null);
  }

  startCookingMode(recipe: Recipe): void {
    this.selectedRecipeSignal.set(null);
    this.cookingModeRecipeSignal.set(recipe);
    this.sound.playTudum();
  }

  exitCookingMode(): void {
    this.cookingModeRecipeSignal.set(null);
  }

  createRecipe(input: CreateRecipeInput): Promise<Recipe | null> {
    return this.send(this.gateway.create(input), (saved) => {
      if (this.catalogue.hasValue()) this.catalogue.update((current) => [saved, ...current]);
      this.notifications.notify(createdNotice(saved));
    });
  }

  async deleteRecipe(id: string): Promise<boolean> {
    const deleted = await this.send(this.gateway.delete(id).pipe(map(() => true)), () => {
      if (this.catalogue.hasValue()) {
        this.catalogue.update((current) => current.filter((r) => r.id !== id));
      }
      if (this.selectedRecipeSignal()?.id === id) {
        this.selectedRecipeSignal.set(null);
      }
      this.notifications.notify(DELETED_NOTICE);
    });
    return deleted ?? false;
  }

  importRecipeFromUrl(url: string): Promise<CreateRecipeInput | null> {
    return this.send(this.gateway.importFromUrl(url), (extracted) => {
      this.sound.playPop();
      this.notifications.notify(importedNotice(extracted));
    });
  }

  // Effets appliqués dans le flux, au moment de la réponse : l'appelant qui attend la promesse
  // reprend la main après, sur un état déjà à jour.
  private async send<T>(request: Observable<T>, onSuccess: (value: T) => void): Promise<T | null> {
    try {
      return await firstValueFrom(
        request.pipe(
          tap({
            next: onSuccess,
            error: (cause: unknown) => {
              this.notifications.notify(failureNotice(cause));
            },
          }),
        ),
      );
    } catch {
      return null;
    }
  }
}
