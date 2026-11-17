import { describe, expect, it } from 'vitest';
import { UserIdSchema } from '../auth/auth-service.js';
import { clampReadMark, pairOf, retentionCutoffs } from './message-rules.js';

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

describe('clampReadMark', () => {
  const now = new Date('2026-11-16T09:00:30.000Z');

  it.each([
    ['passée', '2026-11-16T09:00:29.999Z', '2026-11-16T09:00:29.999Z'],
    ['à l’instant même', '2026-11-16T09:00:30.000Z', '2026-11-16T09:00:30.000Z'],
    ['future, ramenée à maintenant', '2026-11-16T09:00:30.001Z', '2026-11-16T09:00:30.000Z'],
    ['lointaine, ramenée à maintenant', '2099-01-01T00:00:00.000Z', '2026-11-16T09:00:30.000Z'],
  ])('garde une marque de lecture %s', (_case, through, expected) => {
    expect(clampReadMark(new Date(through), now)).toEqual(new Date(expected));
  });
});

describe('retentionCutoffs', () => {
  it.each([
    [
      'au même instant de l’année précédente, à la milliseconde',
      '2026-11-17T03:17:00.123Z',
      '2025-11-17T03:17:00.123Z',
      '2026-11-16T03:17:00.123Z',
    ],
    [
      'par année civile, et non 365 jours, après un 29 février',
      '2028-03-01T03:17:00.000Z',
      '2027-03-01T03:17:00.000Z',
      '2028-02-29T03:17:00.000Z',
    ],
    [
      'au 1er mars de l’année précédente depuis un 29 février',
      '2028-02-29T12:00:00.000Z',
      '2027-03-01T12:00:00.000Z',
      '2028-02-28T12:00:00.000Z',
    ],
    [
      'par-delà le passage d’année',
      '2027-01-01T00:00:00.000Z',
      '2026-01-01T00:00:00.000Z',
      '2026-12-31T00:00:00.000Z',
    ],
  ])('fixe les seuils %s', (_case, now, messagesBefore, emptyConversationsBefore) => {
    expect(retentionCutoffs(Date.parse(now))).toEqual({
      messagesBefore: new Date(messagesBefore),
      emptyConversationsBefore: new Date(emptyConversationsBefore),
    });
  });
});
