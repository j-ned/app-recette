import { describe, expect, it } from 'vitest';
import { type UserId, UserIdSchema, type Viewer } from '../auth/auth-service.js';
import { aStoredComment } from '../testing/comment-builder.js';
import { decideCommentAction } from './comment-authorization.js';

const anaId = UserIdSchema.parse('user-ana');
const cleoId = UserIdSchema.parse('user-cleo');

const viewers = {
  'Ana, autrice du commentaire': {
    kind: 'user',
    id: anaId,
    name: 'Ana',
    role: 'user',
    twoFactorEnabled: false,
  },
  'Bob, sans lien': {
    kind: 'user',
    id: UserIdSchema.parse('user-bob'),
    name: 'Bob',
    role: 'user',
    twoFactorEnabled: false,
  },
  'Cléo, propriétaire de la recette': {
    kind: 'user',
    id: cleoId,
    name: 'Cléo',
    role: 'user',
    twoFactorEnabled: false,
  },
} as const satisfies Record<string, Viewer>;

const owners = {
  'de Cléo': cleoId,
  'd’Ana': anaId,
  'de démonstration': null,
} as const satisfies Record<string, UserId | null>;

const byAna = aStoredComment({ authorId: anaId });

type Case = Readonly<{
  action: 'edit' | 'delete';
  viewer: keyof typeof viewers;
  recipe: keyof typeof owners;
  expected: 'allowed' | 'forbidden';
}>;

describe('decideCommentAction', () => {
  it.each<Case>([
    {
      action: 'edit',
      viewer: 'Ana, autrice du commentaire',
      recipe: 'de Cléo',
      expected: 'allowed',
    },
    {
      action: 'edit',
      viewer: 'Cléo, propriétaire de la recette',
      recipe: 'de Cléo',
      expected: 'forbidden',
    },
    { action: 'edit', viewer: 'Bob, sans lien', recipe: 'de Cléo', expected: 'forbidden' },
    {
      action: 'edit',
      viewer: 'Ana, autrice du commentaire',
      recipe: 'de démonstration',
      expected: 'allowed',
    },
    { action: 'edit', viewer: 'Ana, autrice du commentaire', recipe: 'd’Ana', expected: 'allowed' },
    {
      action: 'delete',
      viewer: 'Ana, autrice du commentaire',
      recipe: 'de Cléo',
      expected: 'allowed',
    },
    {
      action: 'delete',
      viewer: 'Cléo, propriétaire de la recette',
      recipe: 'de Cléo',
      expected: 'allowed',
    },
    { action: 'delete', viewer: 'Bob, sans lien', recipe: 'de Cléo', expected: 'forbidden' },
    {
      action: 'delete',
      viewer: 'Ana, autrice du commentaire',
      recipe: 'de démonstration',
      expected: 'allowed',
    },
    {
      action: 'delete',
      viewer: 'Bob, sans lien',
      recipe: 'de démonstration',
      expected: 'forbidden',
    },
    {
      action: 'delete',
      viewer: 'Ana, autrice du commentaire',
      recipe: 'd’Ana',
      expected: 'allowed',
    },
  ])(
    '$action par $viewer sur une recette $recipe : $expected',
    ({ action, viewer, recipe, expected }) => {
      expect(decideCommentAction(byAna, owners[recipe], viewers[viewer], action)).toEqual({
        kind: expected,
      });
    },
  );

  it.each(['edit', 'delete'] as const)(
    'signale un commentaire introuvable avant tout droit (%s)',
    (action) => {
      expect(decideCommentAction(null, cleoId, viewers['Bob, sans lien'], action)).toEqual({
        kind: 'not-found',
      });
    },
  );
});
