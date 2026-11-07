import { sql } from 'drizzle-orm';
import { toResult, windowStartOf, type RateLimiter } from '../rate-limit.js';
import type { AppDatabase } from './drizzle-store.js';
import { rateLimits } from './schema.js';

/** Upsert atomique : l'incrément et le changement de fenêtre se font en une instruction. */
export function createDrizzleRateLimiter(db: AppDatabase): RateLimiter {
  return {
    async hit({ key, limit, windowMs, now }) {
      const windowStart = windowStartOf(now, windowMs);
      const [row] = await db
        .insert(rateLimits)
        .values({ key, windowStart, count: 1 })
        .onConflictDoUpdate({
          target: rateLimits.key,
          set: {
            count: sql`case when ${rateLimits.windowStart} = excluded.window_start
              then ${rateLimits.count} + 1 else 1 end`,
            windowStart: sql`excluded.window_start`,
          },
        })
        .returning({ count: rateLimits.count });
      if (!row) throw new Error('Compteur de débit sans ligne retournée');
      return toResult(row.count, limit, windowStart, windowMs);
    },
  };
}
