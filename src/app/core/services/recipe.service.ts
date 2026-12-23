import { Injectable, ResourceStatus, computed, inject, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Observable, firstValueFrom, map, tap } from 'rxjs';
import {
  CreateRecipeInput,
  NewRecipeRequest,
  Recipe,
  RecipeCategory,
} from '../models/recipe.model';
import type { RecipeRating } from '../models/recipe-rating.model';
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

const createdNotice = ({ title, visibility }: Recipe): NoticeMessage => ({
  kind: 'success',
  text:
    visibility.kind === 'group'
      ? `Recette « ${title} » partagée avec « ${visibility.groupName} ».`
      : `Recette « ${title} » ajoutée au catalogue.`,
});

const DELETED_NOTICE: NoticeMessage = { kind: 'success', text: 'Recette supprimée.' };

function importedNotice({ title, ingredients, steps }: CreateRecipeInput): NoticeMessage {
  const missing = [
    ...(ingredients.length === 0 ? ['ingrédients'] : []),
    ...(steps.length === 0 ? ['étapes'] : []),
  ];
  if (missing.length > 0) {
    return {
      kind: 'warning',
      text: `Recette « ${title} » importée sans ${missing.join(' ni ')} : le site ne les fournit pas. Complétez-la avant de l’enregistrer.`,
    };
  }
  return {
    kind: 'success',
    text: `Recette « ${title} » importée : ${counted(ingredients.length, 'ingrédient')}, ${counted(steps.length, 'étape')}. Vérifiez-la puis enregistrez-la.`,
  };
}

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
  // Recette et convives en un seul signal : le lecteur ne peut pas les voir désynchronisés.
  private readonly cookingSession = signal<{ recipe: Recipe; servings: number } | null>(null);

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
  readonly cookingModeRecipe = computed<Recipe | null>(() => this.cookingSession()?.recipe ?? null);
  readonly cookingModeServings = computed<number | null>(
    () => this.cookingSession()?.servings ?? null,
  );

  // Categories list
  readonly categories: readonly RecipeCategory[] = [
    'Tendances',
    'Express (<20m)',
    'Classiques & Terroir',
    'Saveurs du Monde',
    'Desserts & Douceurs',
    'Végétarien',
  ] as const;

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

  /** La fiche ouverte reste derrière le lecteur : la quitter y ramène, convives compris. */
  startCookingMode(recipe: Recipe, servings = recipe.servings): void {
    this.cookingSession.set({ recipe, servings });
    this.sound.playTudum();
  }

  exitCookingMode(): void {
    this.cookingSession.set(null);
  }

  createRecipe(request: NewRecipeRequest): Promise<Recipe | null> {
    return this.send(this.gateway.create(request), (saved) => {
      this.addRecipe(saved);
      this.notifications.notify(createdNotice(saved));
    });
  }

  addRecipe(recipe: Recipe): void {
    if (this.catalogue.hasValue()) this.catalogue.update((current) => [recipe, ...current]);
  }

  async deleteRecipe(id: string): Promise<boolean> {
    const deleted = await this.send(this.gateway.delete(id).pipe(map(() => true)), () => {
      this.forgetRecipe(id);
      this.notifications.notify(DELETED_NOTICE);
    });
    return deleted ?? false;
  }

  replaceRecipe(recipe: Recipe): void {
    this.changeRecipe(recipe.id, () => recipe);
  }

  applyRating(id: string, rating: RecipeRating): void {
    this.changeRecipe(id, (recipe) => ({ ...recipe, rating }));
  }

  forgetRecipe(id: string): void {
    if (this.catalogue.hasValue()) {
      this.catalogue.update((current) => current.filter((r) => r.id !== id));
    }
    if (this.selectedRecipeSignal()?.id === id) {
      this.selectedRecipeSignal.set(null);
    }
  }

  importRecipeFromUrl(url: string): Promise<CreateRecipeInput | null> {
    return this.send(this.gateway.importFromUrl(url), (extracted) => {
      this.sound.playPop();
      this.notifications.notify(importedNotice(extracted));
    });
  }

  private changeRecipe(id: string, change: (recipe: Recipe) => Recipe): void {
    if (this.catalogue.hasValue()) {
      this.catalogue.update((current) => current.map((r) => (r.id === id ? change(r) : r)));
    }
    this.selectedRecipeSignal.update((open) => (open?.id === id ? change(open) : open));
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
