import { describe, expect, it } from 'vitest';
import type { CreateRecipeInput } from '../../src/app/core/models/recipe.model.js';
import { UserIdSchema } from '../auth/auth-service.js';
import { GroupIdSchema } from '../groups/group-store.js';
import {
  aCreateRecipeInput,
  aGroupRecipe,
  aPrivateRecipe,
  aStoredRecipe,
} from '../testing/recipe-builder.js';
import { copyDecision } from './recipe-copy.js';

const MARTIN = {
  id: GroupIdSchema.parse('0b6f1e2a-4c3d-4e5f-8a9b-1c2d3e4f5a6b'),
  name: 'Famille Martin',
};
const ANA = UserIdSchema.parse('user-ana');
const HIDDEN_AT = '2026-11-12T09:30:00.000Z';

const richContent = {
  title: 'Tarte Tatin de mamie',
  bannerUrl: 'https://images.unsplash.com/photo-1568571780765-9276ac8b75a2?w=1600',
  caloriesPerServing: 420,
  matchPercentage: 87,
  tags: ['Dessert', 'Automne'],
} satisfies Partial<CreateRecipeInput>;

describe('copyDecision', () => {
  it('rend copiable une recette publique non masquée, avec tout son contenu et rien de son identité', () => {
    const source = aStoredRecipe({
      ...richContent,
      id: 'tarte-ana',
      createdAt: '2026-10-01T08:00:00.000Z',
      ownerId: ANA,
    });

    expect(copyDecision(source)).toStrictEqual({
      kind: 'copyable',
      content: aCreateRecipeInput(richContent),
    });
  });

  it('garde la photo de la recette telle quelle dans le contenu copié', () => {
    const imageUrl =
      'https://recette.example/photos/recipes/00000000-0000-4000-8000-000000000001.webp';

    const decision = copyDecision(aStoredRecipe({ ownerId: ANA, imageUrl }));

    expect(decision).toMatchObject({ kind: 'copyable', content: { imageUrl } });
  });

  it.each([
    ['une recette de groupe', () => aGroupRecipe(MARTIN)],
    ['une recette privée', () => aPrivateRecipe()],
    ['une recette de groupe masquée', () => aGroupRecipe(MARTIN, { hiddenAt: HIDDEN_AT })],
    ['une recette privée masquée', () => aPrivateRecipe({ hiddenAt: HIDDEN_AT })],
  ])('refuse %s : not-public', (_case, source) => {
    expect(copyDecision(source())).toStrictEqual({ kind: 'not-public' });
  });

  it('refuse une recette publique masquée : hidden', () => {
    expect(copyDecision(aStoredRecipe({ ownerId: ANA, hiddenAt: HIDDEN_AT }))).toStrictEqual({
      kind: 'hidden',
    });
  });
});
