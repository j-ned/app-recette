import { describe, expect, it } from 'vitest';
import { UserIdSchema } from '../auth/auth-service.js';
import { aStoredRecipe } from '../testing/recipe-builder.js';
import { decideModeratorEdit } from './moderation-decision.js';

describe('decideModeratorEdit', () => {
  it('refuse de modifier une recette inconnue', () => {
    expect(decideModeratorEdit(null)).toEqual({ kind: 'not-found' });
  });

  it('refuse de modifier la recette d’un membre', () => {
    const recipe = aStoredRecipe({ ownerId: UserIdSchema.parse('user-ana') });

    expect(decideModeratorEdit(recipe)).toEqual({ kind: 'owned' });
  });

  it('autorise une recette de démonstration et la rend', () => {
    const recipe = aStoredRecipe({ ownerId: null });

    expect(decideModeratorEdit(recipe)).toEqual({ kind: 'allowed', recipe });
  });

  it('autorise une recette de démonstration masquée', () => {
    const recipe = aStoredRecipe({ ownerId: null, hiddenAt: '2026-11-12T09:30:00.000Z' });

    expect(decideModeratorEdit(recipe)).toEqual({ kind: 'allowed', recipe });
  });
});
