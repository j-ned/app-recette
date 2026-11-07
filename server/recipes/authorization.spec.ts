import { describe, expect, it } from 'vitest';
import { UserIdSchema, type Viewer } from '../auth/auth-service';
import { aStoredRecipe } from '../testing/recipe-builder';
import { decideWrite } from './authorization';

const anaId = UserIdSchema.parse('user-ana');
const ana = { kind: 'user', id: anaId } as const satisfies Viewer;
const bob = { kind: 'user', id: UserIdSchema.parse('user-bob') } as const satisfies Viewer;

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
