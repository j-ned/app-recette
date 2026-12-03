import { assert } from 'vitest';
import { INITIAL_RECIPES } from '../data/initial-recipes';
import { aCreateRecipeInput } from '../../features/recipes/testing/recipe.builder';
import { CreateRecipeSchema, RecipeSchema, UpdateRecipeSchema } from './recipe.model';

const visibility = { kind: 'public' } as const;
const rating = { kind: 'new' } as const;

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
      rating,
      ownerId: 'user-ana',
    };

    expect(RecipeSchema.parse(response)).toEqual({
      ...content,
      canEdit: false,
      canCopy: true,
      hiddenAt: null,
      visibility,
      rating,
    });
  });

  it('refuse une recette qui ne dit pas si le lecteur peut l’éditer', () => {
    expect(
      RecipeSchema.safeParse({ ...content, canCopy: false, hiddenAt: null, visibility, rating })
        .success,
    ).toBe(false);
  });

  it('refuse une recette qui ne dit pas si le lecteur peut la copier', () => {
    expect(
      RecipeSchema.safeParse({ ...content, canEdit: true, hiddenAt: null, visibility, rating })
        .success,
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
        rating,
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
      rating,
    };

    expect(RecipeSchema.parse(response)).toEqual(response);
  });

  it('refuse une recette qui ne dit pas si elle est masquée', () => {
    expect(
      RecipeSchema.safeParse({ ...content, canEdit: true, canCopy: false, visibility, rating })
        .success,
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
        rating,
      }).success,
    ).toBe(false);
  });

  it('refuse une recette qui ne dit pas qui peut la voir', () => {
    expect(
      RecipeSchema.safeParse({ ...content, canEdit: true, canCopy: false, hiddenAt: null, rating })
        .success,
    ).toBe(false);
  });

  it('refuse une recette qui ne dit pas son score', () => {
    expect(
      RecipeSchema.safeParse({
        ...content,
        canEdit: true,
        canCopy: false,
        hiddenAt: null,
        visibility,
      }).success,
    ).toBe(false);
  });

  it('refuse un score illisible', () => {
    expect(
      RecipeSchema.safeParse({
        ...content,
        canEdit: true,
        canCopy: false,
        hiddenAt: null,
        visibility,
        rating: { kind: 'rated', percent: 98 },
      }).success,
    ).toBe(false);
  });

  it('lit le score d’une recette qui a assez de votes', () => {
    const response = {
      ...content,
      canEdit: false,
      canCopy: false,
      hiddenAt: null,
      visibility,
      rating: { kind: 'rated', percent: 80, votes: 5 },
    };

    expect(RecipeSchema.parse(response)).toEqual(response);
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
      rating,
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
        rating,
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

describe('Le pourcentage ne vient pas du client', () => {
  const sentPercentages = [87, 98, 12, 'élevé', null];

  it.each(sentPercentages)('écarte sans refus celui envoyé à la création (%j)', (sent) => {
    const input = aCreateRecipeInput();

    expect(CreateRecipeSchema.safeParse({ ...input, matchPercentage: sent })).toEqual({
      success: true,
      data: input,
    });
  });

  it.each(sentPercentages)('écarte sans refus celui envoyé dans une mise à jour (%j)', (sent) => {
    expect(UpdateRecipeSchema.safeParse({ title: 'Revue', matchPercentage: sent })).toEqual({
      success: true,
      data: { title: 'Revue' },
    });
  });

  it('n’ajoute rien à une recette servie', () => {
    const response = {
      ...aCreateRecipeInput(),
      id: 'recette-serveur',
      createdAt: '2026-11-07T10:00:00.000Z',
      canEdit: true,
      canCopy: true,
      hiddenAt: null,
      visibility,
      rating,
    };

    expect(RecipeSchema.parse(response)).toEqual(response);
  });
});
