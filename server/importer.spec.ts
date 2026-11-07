import { describe, it, expect } from 'vitest';
import { UnsafeUrlError } from './errors.js';
import {
  importRecipeFromUrl,
  inferCategory,
  parseIngredientLine,
  parseIsoDurationToMinutes,
} from './importer.js';

describe('Recipe Importer Utils', () => {
  it('devrait convertir les durées ISO 8601 en minutes', () => {
    expect(parseIsoDurationToMinutes('PT25M')).toBe(25);
    expect(parseIsoDurationToMinutes('PT1H')).toBe(60);
    expect(parseIsoDurationToMinutes('PT1H30M')).toBe(90);
    expect(parseIsoDurationToMinutes('P1DT2H')).toBe(26 * 60);
    expect(parseIsoDurationToMinutes('')).toBe(0);
  });

  it('devrait découper intelligemment les lignes d’ingrédients', () => {
    const res1 = parseIngredientLine('250 g de farine');
    expect(res1.amount).toBe('250 g');
    expect(res1.name).toBe('Farine');

    const res2 = parseIngredientLine("2 cuillères à soupe d'eau");
    expect(res2.amount).toBe('2 cuillères à soupe');
    expect(res2.name).toBe('Eau');

    const res3 = parseIngredientLine('140 g de beurre');
    expect(res3.amount).toBe('140 g');
    expect(res3.name).toBe('Beurre');

    const res4 = parseIngredientLine('3 poireaux');
    expect(res4.amount).toBe('3');
    expect(res4.name).toBe('Poireaux');
  });

  it('devrait inférer la bonne catégorie RecetteFlix', () => {
    expect(inferCategory('Tarte aux poireaux et aux lardons')).toBe('Classiques & Terroir');
    expect(inferCategory('Moelleux au chocolat noir fondant')).toBe('Desserts & Douceurs');
    expect(inferCategory('Ramen tonkotsu japonais')).toBe('Saveurs du Monde');
    expect(inferCategory('Salade rapide express', [], 15)).toBe('Express (<20m)');
  });
});

describe('importRecipeFromUrl', () => {
  const jsonLdPage = `<html><head><script type="application/ld+json">${JSON.stringify({
    '@type': 'Recipe',
    name: 'Tarte aux poireaux',
    description: 'Une tarte fondante et rapide.',
    image: 'https://assets.afcdn.com/recipe/tarte.jpg',
    recipeIngredient: ['250 g de farine', '3 poireaux'],
    recipeInstructions: [{ '@type': 'HowToStep', text: 'Préchauffer le four.' }],
    prepTime: 'PT20M',
    cookTime: 'PT30M',
    recipeYield: '6 personnes',
  })}</script></head></html>`;

  it('extrait la recette du JSON-LD de la page récupérée', async () => {
    const recipe = await importRecipeFromUrl('https://www.marmiton.org/x', () =>
      Promise.resolve(jsonLdPage),
    );

    expect(recipe).toMatchObject({
      title: 'Tarte aux poireaux',
      prepTimeMinutes: 20,
      cookTimeMinutes: 30,
      servings: 6,
      ingredients: [
        { amount: '250 g', name: 'Farine' },
        { amount: '3', name: 'Poireaux' },
      ],
      steps: [{ order: 1, instruction: 'Préchauffer le four.' }],
    });
  });

  it('refuse par défaut une URL pointant vers le réseau interne', async () => {
    await expect(
      importRecipeFromUrl('http://169.254.169.254/latest/meta-data/'),
    ).rejects.toBeInstanceOf(UnsafeUrlError);
  });
});
