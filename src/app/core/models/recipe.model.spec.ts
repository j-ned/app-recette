import { assert } from 'vitest';
import { INITIAL_RECIPES } from '../data/initial-recipes';
import { RecipeSchema } from './recipe.model';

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
