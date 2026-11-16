import {
  FAMILLE_MARTIN,
  aGroupRecipe,
  aPrivateRecipe,
  aRecipe,
} from '../../recipes/testing/recipe.builder';
import { visibilityActions } from './visibility-actions';

const HIDDEN_AT = '2026-11-13T09:30:00.000Z';

describe('visibilityActions (actions de visibilité offertes sur la fiche)', () => {
  it.each([
    {
      recipe: 'privée de l’auteur',
      of: aPrivateRecipe({ canEdit: true }),
      actions: ['publish', 'reserve'],
    },
    {
      recipe: 'privée et masquée de l’auteur',
      of: aPrivateRecipe({ canEdit: true, hiddenAt: HIDDEN_AT }),
      actions: ['publish', 'reserve'],
    },
    {
      recipe: 'de groupe de l’auteur',
      of: aGroupRecipe(FAMILLE_MARTIN, { canEdit: true }),
      actions: ['publish'],
    },
    {
      recipe: 'de groupe et masquée de l’auteur',
      of: aGroupRecipe(FAMILLE_MARTIN, { canEdit: true, hiddenAt: HIDDEN_AT }),
      actions: ['publish'],
    },
    { recipe: 'publique de l’auteur', of: aRecipe({ canEdit: true }), actions: ['copy'] },
    {
      recipe: 'publique et masquée de l’auteur',
      of: aRecipe({ canEdit: true, hiddenAt: HIDDEN_AT }),
      actions: [],
    },
    { recipe: 'privée d’autrui', of: aPrivateRecipe({ canEdit: false }), actions: [] },
    {
      recipe: 'de groupe d’autrui',
      of: aGroupRecipe(FAMILLE_MARTIN, { canEdit: false }),
      actions: [],
    },
    { recipe: 'publique d’autrui', of: aRecipe({ canEdit: false }), actions: [] },
  ])('offre $actions pour une recette $recipe', ({ of, actions }) => {
    expect(visibilityActions(of)).toEqual(actions);
  });
});
