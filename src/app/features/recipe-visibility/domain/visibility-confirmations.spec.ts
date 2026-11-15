import { FAMILLE_MARTIN, aGroupRecipe, aPrivateRecipe } from '../../recipes/testing/recipe.builder';
import { publicationRequest } from './visibility-confirmations';

const DEFINITIVE =
  'Tout le monde pourra la voir, avec ses commentaires et ses votes. Cette action est définitive.';

describe('publicationRequest (rendre une recette publique)', () => {
  it('demande de rendre publique la recette nommée, en prévenant que c’est définitif', () => {
    expect(publicationRequest(aPrivateRecipe({ title: 'Carnet de mamie' }))).toEqual({
      title: 'Rendre « Carnet de mamie » publique ?',
      message: DEFINITIVE,
      confirmLabel: 'Rendre publique',
    });
  });

  it('pose la même question pour une recette de groupe, titre gardé tel quel', () => {
    const title = '<b>Galette</b> & « rois »';

    expect(publicationRequest(aGroupRecipe(FAMILLE_MARTIN, { title }))).toEqual({
      title: 'Rendre « ' + title + ' » publique ?',
      message: DEFINITIVE,
      confirmLabel: 'Rendre publique',
    });
  });
});
