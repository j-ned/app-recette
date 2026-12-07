import { describe, expect, it } from 'vitest';
import type { CreateRecipeInput } from '../../src/app/core/models/recipe.model.js';
import { UserIdSchema, type Viewer } from '../auth/auth-service.js';
import { GroupIdSchema } from '../groups/group-store.js';
import { anAdminActor } from '../testing/admin.js';
import {
  aCreateRecipeInput,
  aGroupRecipe,
  aPrivateRecipe,
  aStoredRecipe,
} from '../testing/recipe-builder.js';
import { copyDecision, copyRefusal } from './recipe-copy.js';

const MARTIN = {
  id: GroupIdSchema.parse('0b6f1e2a-4c3d-4e5f-8a9b-1c2d3e4f5a6b'),
  name: 'Famille Martin',
};
const ANA_ID = UserIdSchema.parse('user-ana');
const HIDDEN_AT = '2026-11-12T09:30:00.000Z';

const ana = {
  kind: 'user',
  id: ANA_ID,
  name: 'Ana',
  role: 'user',
  twoFactorEnabled: false,
} as const satisfies Viewer;
const cleo = {
  kind: 'user',
  id: UserIdSchema.parse('user-cleo'),
  name: 'Cléo',
  role: 'user',
  twoFactorEnabled: false,
} as const satisfies Viewer;
const admin = anAdminActor();
const visitor = { kind: 'anonymous' } as const satisfies Viewer;

const richContent = {
  title: 'Tarte Tatin de mamie',
  bannerUrl: 'https://images.unsplash.com/photo-1568571780765-9276ac8b75a2?w=1600',
  caloriesPerServing: 420,
  tags: ['Dessert', 'Automne'],
} satisfies Partial<CreateRecipeInput>;

const anasPublic = () => aStoredRecipe({ ownerId: ANA_ID });
const demo = (overrides: Parameters<typeof aStoredRecipe>[0] = {}) =>
  aStoredRecipe({ ownerId: null, ...overrides });

describe('copyDecision', () => {
  it('rend copiable une recette publique non masquée, avec tout son contenu et rien de son identité', () => {
    const source = aStoredRecipe({
      ...richContent,
      id: 'tarte-ana',
      createdAt: '2026-10-01T08:00:00.000Z',
      ownerId: ANA_ID,
    });

    expect(copyDecision(source, ana)).toStrictEqual({
      kind: 'copyable',
      content: aCreateRecipeInput(richContent),
    });
  });

  it('garde la photo de la recette telle quelle dans le contenu copié', () => {
    const imageUrl =
      'https://recette.example/photos/recipes/00000000-0000-4000-8000-000000000001.webp';

    const decision = copyDecision(aStoredRecipe({ ownerId: ANA_ID, imageUrl }), ana);

    expect(decision).toMatchObject({ kind: 'copyable', content: { imageUrl } });
  });

  it.each([
    ['une recette de groupe', () => aGroupRecipe(MARTIN)],
    ['une recette privée', () => aPrivateRecipe()],
    ['une recette de groupe masquée', () => aGroupRecipe(MARTIN, { hiddenAt: HIDDEN_AT })],
    ['une recette privée masquée', () => aPrivateRecipe({ hiddenAt: HIDDEN_AT })],
  ])('refuse %s : not-public', (_case, source) => {
    expect(copyDecision(source(), ana)).toStrictEqual({ kind: 'not-public' });
  });

  it('refuse une recette publique masquée : hidden', () => {
    expect(
      copyDecision(aStoredRecipe({ ownerId: ANA_ID, hiddenAt: HIDDEN_AT }), ana),
    ).toStrictEqual({
      kind: 'hidden',
    });
  });

  it.each([
    ['un membre', () => cleo],
    ['l’admin', () => admin],
  ])(
    'rend copiable à %s une recette de démonstration, avec son contenu et sans auteur',
    (_case, viewer) => {
      const source = demo({
        ...richContent,
        id: 'tarte-demo',
        createdAt: '2026-01-01T00:00:00.000Z',
      });

      expect(copyDecision(source, viewer())).toStrictEqual({
        kind: 'copyable',
        content: aCreateRecipeInput(richContent),
      });
    },
  );

  it('refuse une recette de démonstration au visiteur : forbidden', () => {
    expect(copyDecision(demo(), visitor)).toStrictEqual({ kind: 'forbidden' });
  });

  it.each([
    ['à Cléo la recette publique d’Ana', () => anasPublic(), () => cleo],
    ['à l’admin la recette publique d’Ana', () => anasPublic(), () => admin],
    ['à l’admin la recette de groupe d’Ana', () => aGroupRecipe(MARTIN), () => admin],
  ])('refuse %s : forbidden', (_case, source, viewer) => {
    expect(copyDecision(source(), viewer())).toStrictEqual({ kind: 'forbidden' });
  });

  it('signale une recette introuvable : not-found', () => {
    expect(copyDecision(null, cleo)).toStrictEqual({ kind: 'not-found' });
  });
});

describe('copyRefusal', () => {
  it.each([
    { cas: 'l’autrice sur sa recette publique', source: anasPublic, viewer: () => ana },
    { cas: 'un membre sur une démonstration', source: () => demo(), viewer: () => cleo },
    { cas: 'l’admin sur une démonstration', source: () => demo(), viewer: () => admin },
  ])('ne refuse rien à $cas', ({ source, viewer }) => {
    expect(copyRefusal(source(), viewer())).toBeNull();
  });

  it.each([
    {
      cas: 'le visiteur sur une démonstration',
      source: () => demo(),
      viewer: () => visitor,
      refusal: 'forbidden',
    },
    {
      cas: 'le visiteur sur une recette publique d’autrice',
      source: anasPublic,
      viewer: () => visitor,
      refusal: 'forbidden',
    },
    {
      cas: 'un membre sur la recette publique d’Ana',
      source: anasPublic,
      viewer: () => cleo,
      refusal: 'forbidden',
    },
    {
      cas: 'l’admin sur la recette publique d’Ana',
      source: anasPublic,
      viewer: () => admin,
      refusal: 'forbidden',
    },
    {
      cas: 'l’admin sur la recette de groupe d’Ana, avant not-public',
      source: () => aGroupRecipe(MARTIN),
      viewer: () => admin,
      refusal: 'forbidden',
    },
    {
      cas: 'l’admin sur la recette privée d’Ana, avant not-public',
      source: () => aPrivateRecipe(),
      viewer: () => admin,
      refusal: 'forbidden',
    },
    {
      cas: 'l’autrice sur sa recette de groupe masquée, not-public avant hidden',
      source: () => aGroupRecipe(MARTIN, { hiddenAt: HIDDEN_AT }),
      viewer: () => ana,
      refusal: 'not-public',
    },
    {
      cas: 'l’autrice sur sa recette publique masquée',
      source: () => aStoredRecipe({ ownerId: ANA_ID, hiddenAt: HIDDEN_AT }),
      viewer: () => ana,
      refusal: 'hidden',
    },
    {
      cas: 'l’admin sur une démonstration masquée',
      source: () => demo({ hiddenAt: HIDDEN_AT }),
      viewer: () => admin,
      refusal: 'hidden',
    },
  ])('refuse $refusal à $cas', ({ source, viewer, refusal }) => {
    expect(copyRefusal(source(), viewer())).toBe(refusal);
  });
});
