import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { RecipeService } from './recipe.service';
import { CreateRecipeInput } from '../models/recipe.model';
import { RecipeGateway } from '../../features/recipes/domain/gateways/recipe.gateway';
import { HttpRecipeGateway } from '../../features/recipes/infra/http-recipe.gateway';

describe('RecipeService', () => {
  let service: RecipeService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RecipeGateway, useClass: HttpRecipeGateway },
      ],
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

  it('devrait basculer le statut favori d’une recette', async () => {
    const firstRecipe = service.recipes()[0];
    const initialFav = firstRecipe.isFavorite;

    await service.toggleFavorite(firstRecipe.id);
    const updated = service.recipes().find((r) => r.id === firstRecipe.id);
    expect(updated?.isFavorite).toBe(!initialFav);
  });

  it('devrait créer une nouvelle recette et l’ajouter au signal', async () => {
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

    const created = await service.createRecipe(input);
    expect(created.id).toBeDefined();
    expect(service.recipes().length).toBe(countBefore + 1);
    expect(service.recipes()[0].title).toBe('Crêpes Bretonnes au Beurre Salé');
  });
});
