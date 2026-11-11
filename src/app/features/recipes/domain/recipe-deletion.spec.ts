import { recipeDeletionRequest } from './recipe-deletion';

describe('recipeDeletionRequest', () => {
  it.each([
    ['Tarte aux pommes', 'Supprimer « Tarte aux pommes » ?'],
    ['Soupe au pistou', 'Supprimer « Soupe au pistou » ?'],
  ])('nomme « %s » et prévient que la suppression est définitive', (recipeTitle, title) => {
    expect(recipeDeletionRequest(recipeTitle)).toEqual({
      title,
      message: 'Cette action est définitive.',
      confirmLabel: 'Supprimer',
    });
  });
});
