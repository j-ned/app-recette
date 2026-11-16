import { INITIAL_RECIPES } from '../data/initial-recipes';
import { aCreateRecipeInput } from '../../features/recipes/testing/recipe.builder';
import { GROUP_NAME_MAX } from './group.model';
import { NewRecipeRequestSchema } from './recipe.model';
import {
  RecipeCopyRequestSchema,
  RecipeVisibilitySchema,
  VisibleToSchema,
} from './recipe-visibility.model';

const GROUP_ID = '0b6f1e2a-4c3d-4e5f-8a9b-1c2d3e4f5a6b';

describe('VisibleToSchema (cible d’une création ou d’un changement de visibilité)', () => {
  it.each([{ kind: 'public' }, { kind: 'group', groupId: GROUP_ID }] as const)(
    'accepte la cible $kind',
    (target) => {
      expect(VisibleToSchema.parse(target)).toEqual(target);
    },
  );

  it.each([
    ['la cible privée', { kind: 'private' }],
    ['un groupe mal formé', { kind: 'group', groupId: 'pas-un-uuid' }],
    ['un groupe sans identifiant', { kind: 'group' }],
    ['une audience inconnue', { kind: 'amis' }],
  ] as const)('refuse %s', (_case, target) => {
    expect(VisibleToSchema.safeParse(target).success).toBe(false);
  });

  it('écarte un nom de groupe envoyé avec la cible', () => {
    expect(
      VisibleToSchema.parse({ kind: 'group', groupId: GROUP_ID, groupName: 'Famille Martin' }),
    ).toEqual({ kind: 'group', groupId: GROUP_ID });
  });
});

describe('RecipeVisibilitySchema (audience servie avec une recette)', () => {
  it.each([
    { kind: 'public' },
    { kind: 'group', groupId: GROUP_ID, groupName: 'Famille Martin' },
    { kind: 'private' },
  ] as const)('lit la visibilité $kind', (served) => {
    expect(RecipeVisibilitySchema.parse(served)).toEqual(served);
  });

  it.each([
    ['un groupe sans nom', { kind: 'group', groupId: GROUP_ID }],
    ['un nom de groupe vide', { kind: 'group', groupId: GROUP_ID, groupName: '' }],
    [
      'un nom de groupe trop long',
      { kind: 'group', groupId: GROUP_ID, groupName: 'é'.repeat(GROUP_NAME_MAX + 1) },
    ],
    ['un groupe mal formé', { kind: 'group', groupId: 'g-1', groupName: 'Famille Martin' }],
  ] as const)('refuse %s', (_case, served) => {
    expect(RecipeVisibilitySchema.safeParse(served).success).toBe(false);
  });

  it('accepte un nom de groupe à la longueur maximale', () => {
    const served = { kind: 'group', groupId: GROUP_ID, groupName: 'é'.repeat(GROUP_NAME_MAX) };

    expect(RecipeVisibilitySchema.parse(served)).toEqual(served);
  });
});

describe('NewRecipeRequestSchema (corps de création)', () => {
  it('crée publique une recette envoyée sans cible', () => {
    expect(NewRecipeRequestSchema.parse(aCreateRecipeInput()).visibleTo).toEqual({
      kind: 'public',
    });
  });

  it('garde la cible de groupe et le contenu', () => {
    const request = NewRecipeRequestSchema.parse({
      ...aCreateRecipeInput({ title: 'Gratin des Martin' }),
      visibleTo: { kind: 'group', groupId: GROUP_ID },
    });

    expect(request).toMatchObject({
      title: 'Gratin des Martin',
      visibleTo: { kind: 'group', groupId: GROUP_ID },
    });
  });

  it('refuse une création privée', () => {
    expect(
      NewRecipeRequestSchema.safeParse({ ...aCreateRecipeInput(), visibleTo: { kind: 'private' } })
        .success,
    ).toBe(false);
  });

  it('écarte un favori envoyé à la création', () => {
    const [content] = INITIAL_RECIPES;

    expect(NewRecipeRequestSchema.parse({ ...content, isFavorite: true })).not.toHaveProperty(
      'isFavorite',
    );
  });
});

describe('RecipeCopyRequestSchema (copie d’une recette publique dans un groupe)', () => {
  it('accepte le groupe visé', () => {
    expect(RecipeCopyRequestSchema.parse({ groupId: GROUP_ID })).toEqual({ groupId: GROUP_ID });
  });

  it.each([
    ['un corps vide', {}],
    ['un groupe mal formé', { groupId: 'pas-un-uuid' }],
    ['un groupe nul', { groupId: null }],
    ['une cible de visibilité', { kind: 'group', groupId: undefined }],
  ] as const)('refuse %s', (_case, body) => {
    expect(RecipeCopyRequestSchema.safeParse(body).success).toBe(false);
  });

  it('écarte tout contenu, auteur ou audience envoyé avec le groupe', () => {
    expect(
      RecipeCopyRequestSchema.parse({
        groupId: GROUP_ID,
        title: 'Titre imposé',
        ownerId: 'user-bob',
        kind: 'public',
      }),
    ).toEqual({ groupId: GROUP_ID });
  });
});
