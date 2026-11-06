import { assert, beforeEach, describe, it, expect } from 'vitest';
import { createStore, type RecipeStore } from './db';
import { CreateRecipeInput, UpdateRecipeSchema } from '../src/app/core/models/recipe.model';

describe('Backend Recipe Store & Validation', () => {
  let store: RecipeStore;

  beforeEach(async () => {
    store = await createStore(undefined);
  });

  it('devrait retourner les recettes initiales', async () => {
    const list = await store.getAll();
    expect(list.length).toBeGreaterThanOrEqual(8);
  });

  it('devrait récupérer une recette par id', async () => {
    const [first] = await store.getAll();
    assert(first, 'le store doit contenir les recettes initiales');
    const recipe = await store.getById(first.id);
    expect(recipe?.title).toBe(first.title);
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
    const [initial] = await store.getAll();
    assert(initial, 'le store doit contenir les recettes initiales');
    const toggled = await store.toggleFavorite(initial.id);
    expect(toggled?.isFavorite).toBe(!initial.isFavorite);
  });

  it('ignore une tentative de réécrire l’id ou la date de création via une mise à jour', async () => {
    const [initial] = await store.getAll();
    assert(initial, 'le store doit contenir les recettes initiales');
    const patch = UpdateRecipeSchema.parse({
      id: 'id-pirate',
      createdAt: '1970-01-01T00:00:00.000Z',
      title: 'Titre modifié',
    });

    const updated = await store.update(initial.id, patch);

    expect(updated).toMatchObject({
      id: initial.id,
      createdAt: initial.createdAt,
      title: 'Titre modifié',
    });
    expect(await store.getById('id-pirate')).toBeNull();
  });
});
