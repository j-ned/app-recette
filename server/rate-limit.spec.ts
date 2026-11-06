import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDrizzleRateLimiter } from './db/drizzle-rate-limiter';
import * as schema from './db/schema';
import { createInMemoryRateLimiter, type RateLimiter } from './rate-limit';

const WINDOW_MS = 60_000;
const T0 = Date.UTC(2026, 10, 6, 12, 0, 0);

interface Harness {
  readonly limiter: RateLimiter;
  readonly dispose: () => Promise<void>;
}

const harnesses: Record<string, () => Promise<Harness>> = {
  mémoire: () =>
    Promise.resolve({ limiter: createInMemoryRateLimiter(), dispose: () => Promise.resolve() }),
  'Postgres (Drizzle)': async () => {
    const client = new PGlite();
    const db = drizzle({ client, schema });
    await migrate(db, { migrationsFolder: 'server/db/migrations' });
    return { limiter: createDrizzleRateLimiter(db), dispose: () => client.close() };
  },
};

for (const [name, makeHarness] of Object.entries(harnesses)) {
  describe(`RateLimiter — ${name}`, () => {
    let harness: Harness;

    beforeEach(async () => {
      harness = await makeHarness();
    });

    afterEach(async () => {
      await harness.dispose();
    });

    const hit = (key: string, now: number) =>
      harness.limiter.hit({ key, limit: 3, windowMs: WINDOW_MS, now });

    it('autorise jusqu’à la limite puis refuse dans la même fenêtre', async () => {
      const results = [];
      for (let i = 0; i < 4; i++) results.push(await hit('ip:1', T0 + i));

      expect(results.map((r) => r.allowed)).toEqual([true, true, true, false]);
      expect(results.map((r) => r.remaining)).toEqual([2, 1, 0, 0]);
    });

    it('donne la fin de fenêtre comme instant de réinitialisation', async () => {
      const result = await hit('ip:1', T0 + 10_000);

      expect(result.resetAt).toBe(T0 + WINDOW_MS);
    });

    it('repart de zéro à la fenêtre suivante', async () => {
      for (let i = 0; i < 4; i++) await hit('ip:1', T0 + i);

      const next = await hit('ip:1', T0 + WINDOW_MS);

      expect(next).toMatchObject({ allowed: true, remaining: 2 });
    });

    it('compte chaque clé séparément', async () => {
      for (let i = 0; i < 3; i++) await hit('ip:1', T0);

      expect(await hit('ip:2', T0)).toMatchObject({ allowed: true, remaining: 2 });
    });

    it('ne laisse pas passer plus que la limite sous requêtes concurrentes', async () => {
      const results = await Promise.all(Array.from({ length: 10 }, () => hit('ip:1', T0)));

      expect(results.filter((r) => r.allowed)).toHaveLength(3);
    });
  });
}
