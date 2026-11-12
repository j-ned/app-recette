import { describe, expect, it } from 'vitest';
import { banExpiry, banStatusOf } from './ban-status.js';

const NOW = Date.UTC(2026, 10, 8, 12, 0, 0);
const DAY_MS = 86_400_000;

describe('banStatusOf', () => {
  it('considère actif un compte non banni, même avec un motif et une échéance future', () => {
    expect(
      banStatusOf(
        { banned: false, banReason: 'Ancien motif', banExpires: new Date(NOW + DAY_MS) },
        NOW,
      ),
    ).toEqual({ kind: 'active' });
  });

  it('considère banni sans limite un compte banni sans échéance', () => {
    expect(banStatusOf({ banned: true, banReason: 'Spam répété', banExpires: null }, NOW)).toEqual({
      kind: 'banned',
      reason: 'Spam répété',
      expiresAt: null,
    });
  });

  it('considère banni un compte dont l’échéance est future, avec motif et échéance', () => {
    expect(
      banStatusOf({ banned: true, banReason: 'Spam répété', banExpires: new Date(NOW + 1) }, NOW),
    ).toEqual({ kind: 'banned', reason: 'Spam répété', expiresAt: '2026-11-08T12:00:00.001Z' });
  });

  it('rend un motif nul tel quel', () => {
    expect(
      banStatusOf({ banned: true, banReason: null, banExpires: new Date(NOW + DAY_MS) }, NOW),
    ).toEqual({ kind: 'banned', reason: null, expiresAt: '2026-11-09T12:00:00.000Z' });
  });

  it.each([
    ['passée', NOW - 1],
    ['égale à maintenant', NOW],
  ])('considère actif un compte dont l’échéance est %s', (_label, expiresMs) => {
    expect(
      banStatusOf({ banned: true, banReason: 'Spam répété', banExpires: new Date(expiresMs) }, NOW),
    ).toEqual({ kind: 'active' });
  });
});

describe('banExpiry', () => {
  it.each([
    [1, '2026-11-09T12:00:00.000Z'],
    [7, '2026-11-15T12:00:00.000Z'],
    [30, '2026-12-08T12:00:00.000Z'],
  ] as const)('fixe l’échéance à %i jour(s) de maintenant', (days, expected) => {
    expect(banExpiry(days, NOW)?.toISOString()).toBe(expected);
  });

  it('ne fixe aucune échéance pour un bannissement sans limite', () => {
    expect(banExpiry(null, NOW)).toBeNull();
  });
});
