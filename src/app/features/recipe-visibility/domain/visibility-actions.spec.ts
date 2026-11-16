import {
  COPYABLE,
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
    {
      recipe: 'publique que le lecteur peut copier, dont il est l’auteur',
      of: aRecipe({ canEdit: true, ...COPYABLE }),
      actions: ['copy'],
    },
    {
      recipe: 'publique que le lecteur peut copier sans en être l’auteur (démonstration)',
      of: aRecipe({ canEdit: false, ...COPYABLE }),
      actions: ['copy'],
    },
    {
      recipe: 'publique et masquée de l’auteur, que le serveur ne laisse pas copier',
      of: aRecipe({ canEdit: true, hiddenAt: HIDDEN_AT }),
      actions: [],
    },
    {
      recipe: 'publique de l’auteur, que le serveur ne laisse pas copier',
      of: aRecipe({ canEdit: true }),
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

  it.each([
    {
      recipe: 'de groupe de l’auteur',
      of: { ...aGroupRecipe(FAMILLE_MARTIN, { canEdit: true }), ...COPYABLE },
      actions: ['publish'],
    },
    {
      recipe: 'privée de l’auteur',
      of: { ...aPrivateRecipe({ canEdit: true }), ...COPYABLE },
      actions: ['publish', 'reserve'],
    },
    {
      recipe: 'de groupe d’autrui',
      of: { ...aGroupRecipe(FAMILLE_MARTIN, { canEdit: false }), ...COPYABLE },
      actions: [],
    },
  ])('n’offre jamais la copie d’une recette $recipe, même copiable', ({ of, actions }) => {
    expect(visibilityActions(of)).toEqual(actions);
  });
});
