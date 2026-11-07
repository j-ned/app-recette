import { assert } from 'vitest';
import { INITIAL_RECIPES } from '../data/initial-recipes';
import { CreateRecipeSchema, RecipeSchema, UpdateRecipeSchema } from './recipe.model';

describe('RecipeSchema (vue publique servie par l’API)', () => {
  const [content] = INITIAL_RECIPES;
  assert(content);

  it('lit canEdit et écarte tout identifiant d’auteur', () => {
    const response = { ...content, canEdit: true, ownerId: 'user-ana' };

    expect(RecipeSchema.parse(response)).toEqual({ ...content, canEdit: true });
  });

  it('refuse une recette qui ne dit pas si le lecteur peut l’éditer', () => {
    expect(RecipeSchema.safeParse(content).success).toBe(false);
  });
});

describe('Le favori n’appartient pas à la recette', () => {
  const [content] = INITIAL_RECIPES;
  assert(content);

  it('écarte un favori servi avec la recette', () => {
    expect(RecipeSchema.parse({ ...content, canEdit: false, isFavorite: true })).not.toHaveProperty(
      'isFavorite',
    );
  });

  it('écarte un favori envoyé à la création', () => {
    expect(CreateRecipeSchema.parse({ ...content, isFavorite: true })).not.toHaveProperty(
      'isFavorite',
    );
  });

  it('ne complète pas une mise à jour partielle avec les valeurs par défaut', () => {
    expect(UpdateRecipeSchema.parse({ title: 'Revue' })).toEqual({ title: 'Revue' });
  });

  it('écarte un favori envoyé dans une mise à jour', () => {
    expect(UpdateRecipeSchema.parse({ title: 'Revue', isFavorite: true })).not.toHaveProperty(
      'isFavorite',
    );
  });
});
