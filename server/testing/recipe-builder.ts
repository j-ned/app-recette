import type { CreateRecipeInput } from '../../src/app/core/models/recipe.model';

const defaults = {
  title: 'Pizza Margherita Napolitaine',
  synopsis: 'Tomate San Marzano, Mozzarella di Bufala et basilic frais.',
  category: 'Tendances',
  imageUrl: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=800',
  prepTimeMinutes: 20,
  cookTimeMinutes: 5,
  servings: 2,
  difficulty: 'Moyen',
  tags: ['Italien'],
  ingredients: [{ name: 'Farine', amount: '300g' }],
  steps: [{ order: 1, instruction: 'Pétrissez et laissez lever 24h.' }],
} satisfies CreateRecipeInput;

export const aCreateRecipeInput = (
  overrides: Partial<CreateRecipeInput> = {},
): CreateRecipeInput => ({
  ...defaults,
  ...overrides,
});
