import type { UserId } from '../auth/auth-service.js';

type Pair = Readonly<{ low: UserId; high: UserId }>;

/** Rangés par ordre de code, comme le `COLLATE "C"` de la base ; `null` pour un compte avec lui-même. */
export function pairOf(a: UserId, b: UserId): Pair | null {
  if (a === b) return null;
  return a < b ? { low: a, high: b } : { low: b, high: a };
}
