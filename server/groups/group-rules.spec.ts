import { describe, expect, it } from 'vitest';
import { decideCreation } from './group-rules.js';

describe('decideCreation', () => {
  it.each([
    [0, { kind: 'create' }],
    [9, { kind: 'create' }],
    [10, { kind: 'quota-reached' }],
    [11, { kind: 'quota-reached' }],
  ])('pour une personne membre de %i groupes, décide %o', (groupsOfUser, expected) => {
    expect(decideCreation(groupsOfUser)).toEqual(expected);
  });
});
