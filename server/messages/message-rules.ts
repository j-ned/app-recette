import type { UserId } from '../auth/auth-service.js';

type Pair = Readonly<{ low: UserId; high: UserId }>;

/** Rangés par ordre de code, comme le `COLLATE "C"` de la base ; `null` pour un compte avec lui-même. */
export function pairOf(a: UserId, b: UserId): Pair | null {
  if (a === b) return null;
  return a < b ? { low: a, high: b } : { low: b, high: a };
}

/** Une marque future masquerait les messages qui arriveront d'ici là : bornée à maintenant. */
export function clampReadMark(through: Date, now: Date): Date {
  return through.getTime() > now.getTime() ? now : through;
}

export type RetentionCutoffs = Readonly<{ messagesBefore: Date; emptyConversationsBefore: Date }>;

const ONE_DAY_MS = 86_400_000;

/** Un an civil (un 29 février recule au 1ᵉʳ mars) ; une conversation vide survit un jour à son ouverture. */
export function retentionCutoffs(nowMs: number): RetentionCutoffs {
  const messagesBefore = new Date(nowMs);
  messagesBefore.setUTCFullYear(messagesBefore.getUTCFullYear() - 1);
  return { messagesBefore, emptyConversationsBefore: new Date(nowMs - ONE_DAY_MS) };
}
