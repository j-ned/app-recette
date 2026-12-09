import { assert, describe, it, expect, vi } from 'vitest';
import { of } from 'rxjs';
import { ImportRecipeUseCase } from './import-recipe.use-case';
import { RecipeGateway } from '../gateways/recipe.gateway';
import { CreateRecipeInput } from '../models/recipe.model';

describe('ImportRecipeUseCase', () => {
  const mockRecipe: CreateRecipeInput = {
    title: 'Tarte aux poireaux et aux lardons',
    synopsis: 'Recette rapide et facile',
    category: 'Classiques & Terroir',
    imageUrl: 'https://assets.afcdn.com/recipe/tarte.jpg',
    prepTimeMinutes: 25,
    cookTimeMinutes: 25,
    servings: 6,
    difficulty: 'Facile',
    tags: ['Marmiton', 'Tarte'],
    ingredients: [{ name: 'Farine', amount: '250g' }],
    steps: [{ order: 1, title: 'Four', instruction: 'Préchauffer à 210°C.' }],
  };

  const importFromUrl = vi.fn().mockReturnValue(of(mockRecipe));
  const mockGateway = new (class extends RecipeGateway {
    override getAll = vi.fn();
    override getById = vi.fn();
    override create = vi.fn();
    override delete = vi.fn();
    override importFromUrl = importFromUrl;
  })();

  const useCase = new ImportRecipeUseCase(mockGateway);

  it('devrait émettre une erreur si l’URL ne commence pas par http', () => {
    let errorCaught = false;
    useCase.execute('invalid-url').subscribe({
      next: () => {
        expect.fail('Ne devrait pas émettre de valeur');
      },
      error: (err: unknown) => {
        errorCaught = true;
        assert(err instanceof Error);
        expect(err.message).toContain('URL invalide');
      },
    });
    expect(errorCaught).toBe(true);
  });

  it('devrait appeler le gateway si l’URL est valide', () => {
    useCase.execute('https://www.marmiton.org/recettes/test.aspx').subscribe((res) => {
      expect(res.title).toBe('Tarte aux poireaux et aux lardons');
      expect(importFromUrl).toHaveBeenCalledWith('https://www.marmiton.org/recettes/test.aspx');
    });
  });
});
