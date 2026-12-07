import { describe, expect, it } from 'vitest';
import { UserIdSchema, type Viewer } from '../auth/auth-service.js';
import { aStoredRecipe } from '../testing/recipe-builder.js';
import { decideWrite } from './authorization.js';

const anaId = UserIdSchema.parse('user-ana');
const ana = {
  kind: 'user',
  id: anaId,
  name: 'Ana',
  role: 'user',
  twoFactorEnabled: false,
} as const satisfies Viewer;
const bob = {
  kind: 'user',
  id: UserIdSchema.parse('user-bob'),
  name: 'Bob',
  role: 'user',
  twoFactorEnabled: false,
} as const satisfies Viewer;

describe('decideWrite', () => {
  it('autorise l’auteur et lui rend la recette visée', () => {
    const recipe = aStoredRecipe({ ownerId: anaId });

    expect(decideWrite(recipe, ana)).toEqual({ kind: 'allowed', recipe });
  });

  it('interdit l’écriture à un autre utilisateur que l’auteur', () => {
    expect(decideWrite(aStoredRecipe({ ownerId: anaId }), bob)).toEqual({ kind: 'forbidden' });
  });

  it('interdit l’écriture sur une recette de démonstration, sans auteur', () => {
    expect(decideWrite(aStoredRecipe({ ownerId: null }), ana)).toEqual({ kind: 'forbidden' });
  });

  it('signale une recette introuvable', () => {
    expect(decideWrite(null, ana)).toEqual({ kind: 'not-found' });
  });
});
