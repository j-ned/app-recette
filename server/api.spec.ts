import { describe, it, expect } from 'vitest';
import { createStore } from './db';
import { CreateRecipeInput } from '../src/app/core/models/recipe.model';

describe('Backend Recipe Store & Validation', () => {
  const store = createStore();

  it('devrait retourner les recettes initiales', async () => {
    const list = await store.getAll();
    expect(list.length).toBeGreaterThanOrEqual(8);
  });

  it('devrait récupérer une recette par id', async () => {
    const list = await store.getAll();
    const recipe = await store.getById(list[0].id);
    expect(recipe).not.toBeNull();
    expect(recipe?.title).toBe(list[0].title);
  });

  it('devrait créer une nouvelle recette persistée', async () => {
    const input: CreateRecipeInput = {
      title: 'Pizza Margherita Napolitaine',
      synopsis: 'Tomate San Marzano, Mozzarella di Bufala et basilic frais.',
      category: 'Tendances',
      imageUrl: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=800',
      prepTimeMinutes: 20,
      cookTimeMinutes: 5,
      servings: 2,
      difficulty: 'Moyen',
      tags: ['Italien', 'Pizza'],
      ingredients: [{ name: 'Farine Caputo', amount: '300g' }],
      steps: [{ order: 1, title: 'Empâtement', instruction: 'Pétrissez et laissez lever 24h.' }],
    };

    const created = await store.create(input);
    expect(created.id).toBeDefined();
    expect(created.createdAt).toBeDefined();

    const fetched = await store.getById(created.id);
    expect(fetched?.title).toBe('Pizza Margherita Napolitaine');
  });

  it('devrait basculer le statut favori', async () => {
    const list = await store.getAll();
    const initial = list[0];
    const toggled = await store.toggleFavorite(initial.id);
    expect(toggled?.isFavorite).toBe(!initial.isFavorite);
  });
});
