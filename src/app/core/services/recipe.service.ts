import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { CreateRecipeInput, Recipe, RecipeCategory } from '../models/recipe.model';
import { SoundService } from './sound.service';
import { RecipeGateway } from '../../features/recipes/domain/gateways/recipe.gateway';

const FAVORITES_KEY = 'recetteflix_favorites_v1';

@Injectable({
  providedIn: 'root',
})
export class RecipeService {
  private readonly gateway = inject(RecipeGateway);
  private readonly sound = inject(SoundService);

  // Core signals
  private readonly recipesSignal = signal<Recipe[]>([]);
  private readonly searchSignal = signal<string>('');
  private readonly activeCategorySignal = signal<string>('Tous');
  private readonly selectedRecipeSignal = signal<Recipe | null>(null);
  private readonly isAddModalOpenSignal = signal<boolean>(false);
  private readonly cookingModeRecipeSignal = signal<Recipe | null>(null);
  private readonly isLoadingSignal = signal<boolean>(false);

  // Readonly exposures
  readonly recipes = this.recipesSignal.asReadonly();
  readonly searchQuery = this.searchSignal.asReadonly();
  readonly activeCategory = this.activeCategorySignal.asReadonly();
  readonly selectedRecipe = this.selectedRecipeSignal.asReadonly();
  readonly isAddModalOpen = this.isAddModalOpenSignal.asReadonly();
  readonly cookingModeRecipe = this.cookingModeRecipeSignal.asReadonly();
  readonly isLoading = this.isLoadingSignal.asReadonly();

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
    const list = this.recipesSignal();
    return list.find((r) => r.isFavorite && r.bannerUrl) ?? list.at(0) ?? null;
  });

  // Computed: Filtered list by search and/or category tab
  readonly filteredRecipes = computed<Recipe[]>(() => {
    const query = this.searchSignal().trim().toLowerCase();
    const cat = this.activeCategorySignal();
    let list = this.recipesSignal();

    if (cat === 'Ma Liste') {
      list = list.filter((r) => r.isFavorite);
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
    return [...this.recipesSignal()]
      .sort((a, b) => b.matchPercentage - a.matchPercentage)
      .slice(0, 10);
  });

  // Computed: My List (Favorites)
  readonly favoriteRecipes = computed<Recipe[]>(() => {
    return this.recipesSignal().filter((r) => r.isFavorite);
  });

  constructor() {
    this.initRecipes();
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

  openAddModal(): void {
    this.isAddModalOpenSignal.set(true);
  }

  closeAddModal(): void {
    this.isAddModalOpenSignal.set(false);
  }

  startCookingMode(recipe: Recipe): void {
    this.selectedRecipeSignal.set(null);
    this.cookingModeRecipeSignal.set(recipe);
    this.sound.playTudum();
  }

  exitCookingMode(): void {
    this.cookingModeRecipeSignal.set(null);
  }

  toggleFavorite(recipeId: string): void {
    this.sound.playPop();

    // Optimistic UI update
    this.recipesSignal.update((current) =>
      current.map((r) => (r.id === recipeId ? { ...r, isFavorite: !r.isFavorite } : r)),
    );

    const currentSelected = this.selectedRecipeSignal();
    if (currentSelected?.id === recipeId) {
      this.selectedRecipeSignal.set({
        ...currentSelected,
        isFavorite: !currentSelected.isFavorite,
      });
    }

    this.persistFavoritesToLocal();

    this.gateway.toggleFavorite(recipeId).subscribe();
  }

  createRecipe(input: CreateRecipeInput): Recipe {
    const newRecipe: Recipe = {
      ...input,
      id: `recette-${Date.now()}`,
      createdAt: new Date().toISOString(),
      matchPercentage: input.matchPercentage ?? 98,
      isFavorite: input.isFavorite ?? false,
      canEdit: true,
    };

    this.recipesSignal.update((current) => [newRecipe, ...current]);

    this.gateway.create(input).subscribe({
      next: (saved) => {
        this.recipesSignal.update((current) =>
          current.map((r) => (r.id === newRecipe.id ? saved : r)),
        );
      },
    });

    return newRecipe;
  }

  deleteRecipe(id: string): void {
    this.recipesSignal.update((current) => current.filter((r) => r.id !== id));
    if (this.selectedRecipeSignal()?.id === id) {
      this.selectedRecipeSignal.set(null);
    }
    this.gateway.delete(id).subscribe();
  }

  async importRecipeFromUrl(url: string): Promise<CreateRecipeInput> {
    try {
      const imported = await firstValueFrom(this.gateway.importFromUrl(url));
      this.sound.playPop();
      return imported;
    } catch (err: unknown) {
      const message = err instanceof Error && err.message ? err.message : undefined;
      throw new Error(message ?? 'Impossible d’extraire la recette depuis ce lien.', {
        cause: err,
      });
    }
  }

  private initRecipes(): void {
    this.isLoadingSignal.set(true);
    const localFavs = this.getLocalFavoriteIds();

    this.gateway.getAll().subscribe({
      next: (recipes) => {
        const merged = recipes.map((r) => ({
          ...r,
          isFavorite: localFavs.has(r.id) || r.isFavorite,
        }));
        this.recipesSignal.set(merged);
        this.isLoadingSignal.set(false);
      },
      error: () => {
        this.isLoadingSignal.set(false);
      },
    });
  }

  private getLocalFavoriteIds(): Set<string> {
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
      const favoriteIds = this.recipesSignal()
        .filter((r) => r.isFavorite)
        .map((r) => r.id);
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(favoriteIds));
    } catch (err) {
      console.error('LocalStorage write error:', err);
    }
  }
}
