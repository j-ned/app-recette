import { describe, expect, it } from 'vitest';
import { UserIdSchema } from '../auth/auth-service.js';
import { type GroupId, GroupIdSchema } from '../groups/group-store.js';
import type { ListScope, ReadScope } from '../moderation/read-scope.js';
import type { StoredRecipe } from '../store.js';
import { aGroupRecipe, aPrivateRecipe, aStoredRecipe } from '../testing/recipe-builder.js';
import {
  memberScope,
  moderatorScope,
  publicScope,
  unrestrictedScope,
} from '../testing/read-scopes.js';
import { canReadRecipe } from './recipe-audience.js';

const ana = UserIdSchema.parse('user-ana');
const bob = UserIdSchema.parse('user-bob');
const cleo = UserIdSchema.parse('user-cleo');
const admin = UserIdSchema.parse('user-admin');

const martin = {
  id: GroupIdSchema.parse('0b6f1e2a-4c3d-4e5f-8a9b-1c2d3e4f5a6b'),
  name: 'Famille Martin',
};
const HIDDEN_AT = '2026-11-12T09:30:00.000Z';

const RECIPES = {
  publique: aStoredRecipe({ ownerId: ana }),
  'publique masquée': aStoredRecipe({ ownerId: ana, hiddenAt: HIDDEN_AT }),
  'démonstration masquée': aStoredRecipe({ ownerId: null, hiddenAt: HIDDEN_AT }),
  'de groupe': aGroupRecipe(martin),
  'de groupe masquée': aGroupRecipe(martin, { hiddenAt: HIDDEN_AT }),
  privée: aPrivateRecipe(),
  'privée masquée': aPrivateRecipe({ hiddenAt: HIDDEN_AT }),
} satisfies Record<string, StoredRecipe>;

type RecipeLabel = keyof typeof RECIPES;

const memberOfMartin = (groupId: GroupId) => groupId === martin.id;
const memberOfNothing = () => false;

const readableBy = (scope: ReadScope | ListScope, isMember: (groupId: GroupId) => boolean) =>
  Object.entries(RECIPES)
    .filter(([, recipe]) =>
      canReadRecipe(
        scope,
        { hiddenAt: recipe.hiddenAt, authorId: recipe.ownerId, audience: recipe.audience },
        isMember,
      ),
    )
    .map(([label]) => label);

describe('canReadRecipe', () => {
  it.each<
    readonly [string, ReadScope | ListScope, (groupId: GroupId) => boolean, readonly RecipeLabel[]]
  >([
    ['le visiteur', publicScope, memberOfNothing, ['publique']],
    ['un membre hors du groupe', memberScope(bob), memberOfNothing, ['publique']],
    ['un membre du groupe', memberScope(cleo), memberOfMartin, ['publique', 'de groupe']],
    [
      'l’autrice, membre du groupe',
      memberScope(ana),
      memberOfMartin,
      [
        'publique',
        'publique masquée',
        'de groupe',
        'de groupe masquée',
        'privée',
        'privée masquée',
      ],
    ],
    [
      'l’autrice, sortie du groupe',
      memberScope(ana),
      memberOfNothing,
      [
        'publique',
        'publique masquée',
        'de groupe',
        'de groupe masquée',
        'privée',
        'privée masquée',
      ],
    ],
    [
      'un lecteur sans restriction',
      unrestrictedScope,
      memberOfNothing,
      [
        'publique',
        'publique masquée',
        'démonstration masquée',
        'de groupe',
        'de groupe masquée',
        'privée',
        'privée masquée',
      ],
    ],
    [
      'l’administration en liste, hors du groupe',
      moderatorScope(admin),
      memberOfNothing,
      ['publique', 'publique masquée', 'démonstration masquée'],
    ],
    [
      'l’administration en liste, membre du groupe',
      moderatorScope(admin),
      memberOfMartin,
      ['publique', 'publique masquée', 'démonstration masquée', 'de groupe', 'de groupe masquée'],
    ],
  ])('laisse lire à %s exactement les recettes attendues', (_reader, scope, isMember, expected) => {
    expect(readableBy(scope, isMember)).toEqual(expected);
  });
});
