import { assert } from 'vitest';
import { INITIAL_RECIPES } from '../data/initial-recipes';
import { aCreateRecipeInput } from '../../features/recipes/testing/recipe.builder';
import {
  CreateRecipeSchema,
  NewRecipeRequestSchema,
  RECIPE_LIMITS,
  RecipeSchema,
  UpdateRecipeSchema,
} from './recipe.model';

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

describe('Bornes d’une recette écrite par un compte', () => {
  const valid = aCreateRecipeInput();
  const ingredient = { name: 'Farine', amount: '300g' };
  const step = { order: 1, instruction: 'Pétrissez.' };
  const long = (length: number) => 'a'.repeat(length);

  const oversized: readonly (readonly [string, Record<string, unknown>])[] = [
    ['un titre trop long', { title: long(RECIPE_LIMITS.title + 1) }],
    ['un synopsis trop long', { synopsis: long(RECIPE_LIMITS.text + 1) }],
    [
      'trop d’ingrédients',
      { ingredients: Array.from({ length: RECIPE_LIMITS.items + 1 }, () => ingredient) },
    ],
    [
      'un nom d’ingrédient trop long',
      { ingredients: [{ ...ingredient, name: long(RECIPE_LIMITS.label + 1) }] },
    ],
    [
      'une quantité trop longue',
      { ingredients: [{ ...ingredient, amount: long(RECIPE_LIMITS.label + 1) }] },
    ],
    [
      'un rayon d’ingrédient trop long',
      { ingredients: [{ ...ingredient, category: long(RECIPE_LIMITS.label + 1) }] },
    ],
    ['trop d’étapes', { steps: Array.from({ length: RECIPE_LIMITS.items + 1 }, () => step) }],
    [
      'une instruction trop longue',
      { steps: [{ ...step, instruction: long(RECIPE_LIMITS.text + 1) }] },
    ],
    ['une astuce trop longue', { steps: [{ ...step, tip: long(RECIPE_LIMITS.text + 1) }] }],
    ['un titre d’étape trop long', { steps: [{ ...step, title: long(RECIPE_LIMITS.label + 1) }] }],
    ['trop d’étiquettes', { tags: Array.from({ length: RECIPE_LIMITS.tags + 1 }, () => 'Rapide') }],
    ['une étiquette trop longue', { tags: [long(RECIPE_LIMITS.tag + 1)] }],
    ['une adresse de photo trop longue', { imageUrl: `https://photos.example/${long(2100)}` }],
    ['une préparation de plus d’une semaine', { prepTimeMinutes: RECIPE_LIMITS.minutes + 1 }],
    ['une cuisson de plus d’une semaine', { cookTimeMinutes: RECIPE_LIMITS.minutes + 1 }],
    ['un nombre de parts démesuré', { servings: RECIPE_LIMITS.servings + 1 }],
    ['des calories démesurées', { caloriesPerServing: RECIPE_LIMITS.calories + 1 }],
  ];

  it.each(oversized)('refuse à la création %s', (_cas, fields) => {
    expect(NewRecipeRequestSchema.safeParse({ ...valid, ...fields }).success).toBe(false);
  });

  it.each(oversized)('refuse dans une mise à jour %s', (_cas, fields) => {
    expect(UpdateRecipeSchema.safeParse(fields).success).toBe(false);
  });

  it('accepte une recette exactement aux bornes', () => {
    const atLimits = {
      ...valid,
      title: long(RECIPE_LIMITS.title),
      synopsis: long(RECIPE_LIMITS.text),
      tags: Array.from({ length: RECIPE_LIMITS.tags }, () => long(RECIPE_LIMITS.tag)),
      ingredients: Array.from({ length: RECIPE_LIMITS.items }, () => ingredient),
      steps: Array.from({ length: RECIPE_LIMITS.items }, () => step),
      prepTimeMinutes: RECIPE_LIMITS.minutes,
      servings: RECIPE_LIMITS.servings,
    };

    expect(NewRecipeRequestSchema.safeParse(atLimits).success).toBe(true);
    expect(UpdateRecipeSchema.safeParse(atLimits).success).toBe(true);
  });

  it.each([
    ['en http', 'http://photos.example/tarte.jpg'],
    ['en javascript:', 'javascript:alert(1)'],
    ['en data:', 'data:image/svg+xml,<svg/>'],
  ])('refuse une photo et une bannière %s, à la création comme en mise à jour', (_cas, url) => {
    expect(NewRecipeRequestSchema.safeParse({ ...valid, imageUrl: url }).success).toBe(false);
    expect(NewRecipeRequestSchema.safeParse({ ...valid, bannerUrl: url }).success).toBe(false);
    expect(UpdateRecipeSchema.safeParse({ imageUrl: url }).success).toBe(false);
    expect(UpdateRecipeSchema.safeParse({ bannerUrl: url }).success).toBe(false);
  });

  it('continue de lire et de copier une recette enregistrée avant les bornes', () => {
    const [stored] = INITIAL_RECIPES;
    assert(stored);
    const legacy = { ...stored, synopsis: long(RECIPE_LIMITS.text + 1) };

    expect(
      RecipeSchema.safeParse({
        ...legacy,
        canEdit: false,
        canCopy: true,
        hiddenAt: null,
        visibility,
        rating,
      }).success,
    ).toBe(true);
    expect(CreateRecipeSchema.safeParse(legacy).success).toBe(true);
  });

  it('garde chaque recette de démonstration dans les bornes d’écriture', () => {
    for (const demo of INITIAL_RECIPES) {
      expect(NewRecipeRequestSchema.safeParse(demo).success, demo.title).toBe(true);
    }
  });
});
