import { assert } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { Observable, of } from 'rxjs';
import { RecipeService } from './recipe.service';
import { CreateRecipeInput, Recipe } from '../models/recipe.model';
import { RecipeGateway } from '../../features/recipes/domain/gateways/recipe.gateway';
import { INITIAL_RECIPES } from '../data/initial-recipes';

/** Gateway en mémoire : le service charge ses recettes via le gateway, pas via HTTP. */
class InMemoryRecipeGateway extends RecipeGateway {
  private recipes: Recipe[] = INITIAL_RECIPES.map((r) => ({ ...r, canEdit: false }));

  getAll(): Observable<Recipe[]> {
    return of(this.recipes);
  }

  getById(id: string): Observable<Recipe> {
    const found = this.recipes.find((r) => r.id === id);
    if (!found) throw new Error(`Recette ${id} introuvable`);
    return of(found);
  }

  create(input: CreateRecipeInput): Observable<Recipe> {
    const saved = {
      ...input,
      id: `saved-${this.recipes.length + 1}`,
      createdAt: '2026-01-01T00:00:00.000Z',
      matchPercentage: input.matchPercentage ?? 98,
      isFavorite: input.isFavorite ?? false,
      canEdit: true,
    };
    this.recipes = [saved, ...this.recipes];
    return of(saved);
  }

  delete(id: string): Observable<void> {
    this.recipes = this.recipes.filter((r) => r.id !== id);
    return of(undefined);
  }

  toggleFavorite(id: string): Observable<Recipe> {
    return this.getById(id);
  }

  importFromUrl(): Observable<CreateRecipeInput> {
    throw new Error('Non utilisé dans ces tests');
  }
}

describe('RecipeService', () => {
  let service: RecipeService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [{ provide: RecipeGateway, useClass: InMemoryRecipeGateway }],
    });
    service = TestBed.inject(RecipeService);
  });

  it('devrait être initialisé avec les recettes de démonstration', () => {
    expect(service.recipes().length).toBeGreaterThan(0);
  });

  it('devrait calculer le hero recipe', () => {
    expect(service.heroRecipe()).not.toBeNull();
  });

  it('devrait filtrer les recettes par recherche textuelle', () => {
    service.setSearchQuery('Burger');
    const filtered = service.filteredRecipes();
    expect(filtered.length).toBeGreaterThan(0);
    expect(
      filtered.every(
        (r) =>
          r.title.toLowerCase().includes('burger') || r.synopsis.toLowerCase().includes('burger'),
      ),
    ).toBe(true);
  });

  it('devrait basculer le statut favori d’une recette', () => {
    const firstRecipe = service.recipes().at(0);
    assert(firstRecipe, 'le catalogue de démonstration doit être chargé');
    const initialFav = firstRecipe.isFavorite;

    service.toggleFavorite(firstRecipe.id);
    const updated = service.recipes().find((r) => r.id === firstRecipe.id);
    expect(updated?.isFavorite).toBe(!initialFav);
  });

  it('devrait créer une nouvelle recette et l’ajouter au signal', () => {
    const countBefore = service.recipes().length;
    const input: CreateRecipeInput = {
      title: 'Crêpes Bretonnes au Beurre Salé',
      synopsis: 'La véritable recette traditionnelle bretonne.',
      category: 'Desserts & Douceurs',
      imageUrl:
        'https://images.unsplash.com/photo-1519676867240-f03562e64548?auto=format&fit=crop&w=800&q=80',
      prepTimeMinutes: 10,
      cookTimeMinutes: 15,
      servings: 4,
      difficulty: 'Facile',
      tags: ['Breton', 'Dessert'],
      ingredients: [
        { name: 'Farine', amount: '250g' },
        { name: 'Lait', amount: '50cl' },
      ],
      steps: [{ order: 1, title: 'Pâte', instruction: 'Mélangez le tout au fouet sans grumeaux.' }],
    };

    const created = service.createRecipe(input);
    expect(created.id).toBeDefined();
    expect(service.recipes().length).toBe(countBefore + 1);
    expect(service.recipes().at(0)?.title).toBe('Crêpes Bretonnes au Beurre Salé');
  });
});
