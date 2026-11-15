import { aGroupRecipe } from '../../recipes/testing/recipe.builder';
import { toGroupRecipeCard } from './group-recipe-card';

const FAMILLE = { id: '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d', name: 'Famille Martin' };

describe('toGroupRecipeCard (carte d’une recette sur la page du groupe)', () => {
  it('rend l’identifiant, le titre, la photo, la catégorie et la durée totale d’une recette visible', () => {
    const recipe = aGroupRecipe(FAMILLE, {
      id: 'soupe',
      title: 'Soupe au pistou',
      imageUrl: 'https://images.example.com/soupe.jpg',
      category: 'Végétarien',
      prepTimeMinutes: 15,
      cookTimeMinutes: 20,
    });

    expect(toGroupRecipeCard(recipe)).toStrictEqual({
      id: 'soupe',
      title: 'Soupe au pistou',
      imageUrl: 'https://images.example.com/soupe.jpg',
      category: 'Végétarien',
      minutesLabel: '35 min',
      hidden: false,
    });
  });

  it.each([
    [0, 0, '0 min'],
    [0, 45, '45 min'],
    [90, 0, '90 min'],
    [25, 160, '185 min'],
  ])(
    'additionne %i min de préparation et %i min de cuisson en « %s »',
    (prepTimeMinutes, cookTimeMinutes, minutesLabel) => {
      const recipe = aGroupRecipe(FAMILLE, { prepTimeMinutes, cookTimeMinutes });

      expect(toGroupRecipeCard(recipe).minutesLabel).toBe(minutesLabel);
    },
  );

  it('signale une recette masquée par la modération, que seule son autrice reçoit encore', () => {
    const recipe = aGroupRecipe(FAMILLE, { hiddenAt: '2026-11-13T09:30:00.000Z' });

    expect(toGroupRecipeCard(recipe).hidden).toBe(true);
  });
});
