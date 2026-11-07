import { Injectable, ResourceStatus, computed, inject, linkedSignal, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { rxResource } from '@angular/core/rxjs-interop';
import { Observable, firstValueFrom, map, tap } from 'rxjs';
import { z } from 'zod';
import { CreateRecipeInput, Recipe, RecipeCategory } from '../models/recipe.model';
import { SoundService } from './sound.service';
import { NotificationStore } from '../notifications/notification-store';
import { toAppError } from '../http/http-problem';
import { RecipeGateway } from '../../features/recipes/domain/gateways/recipe.gateway';
import { SessionStore } from '../../features/auth/session.store';

const FAVORITES_KEY = 'recetteflix_favorites_v1';
const ProblemDetailSchema = z.object({ detail: z.string().min(1) });

@Injectable({
  providedIn: 'root',
})
export class RecipeService {
  private readonly gateway = inject(RecipeGateway);
  private readonly sound = inject(SoundService);
  private readonly notifications = inject(NotificationStore);
  private readonly session = inject(SessionStore);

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
  private readonly favoriteIdsSignal = signal<ReadonlySet<string>>(this.getLocalFavoriteIds());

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
    const favorites = this.favoriteIdsSignal();
    return list.find((r) => favorites.has(r.id) && r.bannerUrl) ?? list.at(0) ?? null;
  });

  // Computed: Filtered list by search and/or category tab
  readonly filteredRecipes = computed<Recipe[]>(() => {
    const query = this.searchSignal().trim().toLowerCase();
    const cat = this.activeCategorySignal();
    let list = this.recipes();

    if (cat === 'Ma Liste') {
      const favorites = this.favoriteIdsSignal();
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
    const favorites = this.favoriteIdsSignal();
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

  isFavorite(recipeId: string): boolean {
    return this.favoriteIdsSignal().has(recipeId);
  }

  toggleFavorite(recipeId: string): void {
    this.sound.playPop();
    this.favoriteIdsSignal.update((current) =>
      current.has(recipeId)
        ? new Set([...current].filter((id) => id !== recipeId))
        : new Set([...current, recipeId]),
    );
    this.persistFavoritesToLocal();
  }

  createRecipe(input: CreateRecipeInput): Promise<Recipe | null> {
    return this.send(this.gateway.create(input), (saved) => {
      if (this.catalogue.hasValue()) this.catalogue.update((current) => [saved, ...current]);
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
    });
    return deleted ?? false;
  }

  importRecipeFromUrl(url: string): Promise<CreateRecipeInput | null> {
    return this.send(this.gateway.importFromUrl(url), () => {
      this.sound.playPop();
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
              this.notifications.notify('error', failureMessage(cause));
            },
          }),
        ),
      );
    } catch {
      return null;
    }
  }

  private getLocalFavoriteIds(): ReadonlySet<string> {
    try {
      const data = localStorage.getItem(FAVORITES_KEY);
      const parsed: unknown = data ? JSON.parse(data) : [];
      return new Set(
        Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [],
      );
    } catch {
      return new Set();
    }
  }

  private persistFavoritesToLocal(): void {
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify([...this.favoriteIdsSignal()]));
    } catch (err) {
      console.error('LocalStorage write error:', err);
    }
  }
}

function failureMessage(cause: unknown): string {
  const error = toAppError(cause);
  switch (error.kind) {
    case 'unauthenticated':
      return 'Votre session a expiré. Connectez-vous pour continuer.';
    case 'forbidden':
      return 'Cette action ne vous est pas autorisée.';
    case 'rate-limited':
      return error.retryAfterSeconds === null
        ? 'Trop de requêtes. Réessayez dans quelques instants.'
        : `Trop de requêtes. Réessayez dans ${secondsLabel(error.retryAfterSeconds)}.`;
    case 'invalid':
      return problemDetail(cause) ?? 'La demande a été refusée par le serveur.';
    case 'not-found':
      return 'La recette demandée est introuvable.';
    case 'network':
      return 'Connexion au serveur impossible. Vérifiez votre réseau.';
    case 'server':
      return 'Le service est indisponible. Réessayez plus tard.';
  }
}

function problemDetail(cause: unknown): string | undefined {
  return cause instanceof HttpErrorResponse
    ? ProblemDetailSchema.safeParse(cause.error).data?.detail
    : undefined;
}

function secondsLabel(seconds: number): string {
  return seconds > 1 ? `${String(seconds)} secondes` : `${String(seconds)} seconde`;
}
