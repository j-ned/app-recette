import { describe, expect, it } from 'vitest';
import { UserIdSchema } from '../auth/auth-service.js';
import { pairOf } from './message-rules.js';

const id = (value: string) => UserIdSchema.parse(value);

describe('pairOf', () => {
  it.each([
    ['dans l’ordre', 'user-ana', 'user-cleo', { low: 'user-ana', high: 'user-cleo' }],
    ['inversés', 'user-cleo', 'user-ana', { low: 'user-ana', high: 'user-cleo' }],
    ['dont l’un prolonge l’autre', 'user-ab', 'user-a', { low: 'user-a', high: 'user-ab' }],
    [
      'par ordre de code, majuscule avant minuscule',
      'user-a',
      'user-B',
      { low: 'user-B', high: 'user-a' },
    ],
  ])('range deux comptes %s', (_case, a, b, expected) => {
    expect(pairOf(id(a), id(b))).toEqual(expected);
  });

  it('ne forme aucune paire d’un compte avec lui-même', () => {
    expect(pairOf(id('user-ana'), id('user-ana'))).toBeNull();
  });
});
