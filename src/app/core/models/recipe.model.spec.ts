import { assert } from 'vitest';
import { INITIAL_RECIPES } from '../data/initial-recipes';
import { CreateRecipeSchema, RecipeSchema, UpdateRecipeSchema } from './recipe.model';

const visibility = { kind: 'public' } as const;

describe('RecipeSchema (vue publique servie par l’API)', () => {
  const [content] = INITIAL_RECIPES;
  assert(content);

  it('lit canEdit et canCopy et écarte tout identifiant d’auteur', () => {
    const response = {
      ...content,
      canEdit: false,
      canCopy: true,
      hiddenAt: null,
      visibility,
      ownerId: 'user-ana',
    };

    expect(RecipeSchema.parse(response)).toEqual({
      ...content,
      canEdit: false,
      canCopy: true,
      hiddenAt: null,
      visibility,
    });
  });

  it('refuse une recette qui ne dit pas si le lecteur peut l’éditer', () => {
    expect(
      RecipeSchema.safeParse({ ...content, canCopy: false, hiddenAt: null, visibility }).success,
    ).toBe(false);
  });

  it('refuse une recette qui ne dit pas si le lecteur peut la copier', () => {
    expect(
      RecipeSchema.safeParse({ ...content, canEdit: true, hiddenAt: null, visibility }).success,
    ).toBe(false);
  });

  it('refuse un droit de copie qui n’est pas un booléen', () => {
    expect(
      RecipeSchema.safeParse({
        ...content,
        canEdit: true,
        canCopy: 'oui',
        hiddenAt: null,
        visibility,
      }).success,
    ).toBe(false);
  });

  it('lit la date de masquage d’une recette masquée par la modération', () => {
    const response = {
      ...content,
      canEdit: true,
      canCopy: false,
      hiddenAt: '2026-11-12T09:30:00.000Z',
      visibility,
    };

    expect(RecipeSchema.parse(response)).toEqual(response);
  });

  it('refuse une recette qui ne dit pas si elle est masquée', () => {
    expect(
      RecipeSchema.safeParse({ ...content, canEdit: true, canCopy: false, visibility }).success,
    ).toBe(false);
  });

  it('refuse une date de masquage qui n’est pas un horodatage ISO', () => {
    expect(
      RecipeSchema.safeParse({
        ...content,
        canEdit: true,
        canCopy: false,
        hiddenAt: 'hier',
        visibility,
      }).success,
    ).toBe(false);
  });

  it('refuse une recette qui ne dit pas qui peut la voir', () => {
    expect(
      RecipeSchema.safeParse({ ...content, canEdit: true, canCopy: false, hiddenAt: null }).success,
    ).toBe(false);
  });

  it.each([
    { kind: 'group', groupId: '0b6f1e2a-4c3d-4e5f-8a9b-1c2d3e4f5a6b', groupName: 'Famille Martin' },
    { kind: 'private' },
  ] as const)('lit la visibilité $kind d’une recette', (served) => {
    const response = {
      ...content,
      canEdit: true,
      canCopy: false,
      hiddenAt: null,
      visibility: served,
    };

    expect(RecipeSchema.parse(response)).toEqual(response);
  });
});

describe('Le favori n’appartient pas à la recette', () => {
  const [content] = INITIAL_RECIPES;
  assert(content);

  it('écarte un favori servi avec la recette', () => {
    expect(
      RecipeSchema.parse({
        ...content,
        canEdit: false,
        canCopy: false,
        hiddenAt: null,
        visibility,
        isFavorite: true,
      }),
    ).not.toHaveProperty('isFavorite');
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
