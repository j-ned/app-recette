import {
  aHiddenComment,
  aHiddenContentPage,
  aHiddenRecipe,
} from '../../features/moderation/testing/moderation-http';
import { HiddenContentPageSchema, HiddenContentQuerySchema } from './moderation.model';

describe('HiddenContentPageSchema (contenus masqués servis à l’administration)', () => {
  it('accepte une page mêlant commentaire, recette d’un membre et recette de démonstration', () => {
    const page = aHiddenContentPage(
      [aHiddenComment(), aHiddenRecipe(), aHiddenRecipe({ id: 'recette-2', authorName: null })],
      { total: 23, page: 2 },
    );

    expect(HiddenContentPageSchema.parse(page)).toEqual(page);
  });

  it.each([
    ['un contenu de type inconnu', { ...aHiddenRecipe(), kind: 'profile' }],
    ['un commentaire sans recette', { ...aHiddenComment(), recipeId: '' }],
    ['un commentaire sans auteur', { ...aHiddenComment(), authorName: null }],
    ['une date de masquage absente', { ...aHiddenRecipe(), hiddenAt: null }],
  ])('refuse %s', (_case, item) => {
    const page = { ...aHiddenContentPage(), items: [item] };

    expect(HiddenContentPageSchema.safeParse(page).success).toBe(false);
  });
});

describe('HiddenContentQuerySchema (page demandée)', () => {
  it('lit la page 1 par défaut et accepte la page 50', () => {
    expect(HiddenContentQuerySchema.parse({})).toEqual({ page: 1 });
    expect(HiddenContentQuerySchema.parse({ page: '50' })).toEqual({ page: 50 });
  });

  it.each([['0'], ['51'], ['1.5'], ['deux']])('refuse la page %s', (page) => {
    expect(HiddenContentQuerySchema.safeParse({ page }).success).toBe(false);
  });
});
