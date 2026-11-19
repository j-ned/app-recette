import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  type Clock,
  createInMemoryRateLimiter,
  RATE_LIMIT_RETENTION_MS,
  RATE_LIMIT_WINDOWS,
  type RateLimitHit,
  type RateLimitOptions,
  type RateLimitWindowMs,
  rateLimitCutoff,
} from './rate-limit.js';
import { runRateLimitRetention } from './rate-limit-retention.js';

// Loin de l'heure réelle : une purge qui lirait l'horloge système effacerait tout.
const NOW = Date.UTC(2031, 5, 15, 3, 0, 0);
const MINUTE_MS = 60_000;
const TWO_HOURS_MS = 7_200_000;

expectTypeOf<RateLimitWindowMs>().toEqualTypeOf<60_000 | 3_600_000>();
expectTypeOf<RateLimitHit['windowMs']>().toEqualTypeOf<RateLimitWindowMs>();
expectTypeOf<RateLimitOptions['windowMs']>().toEqualTypeOf<RateLimitWindowMs>();
expectTypeOf<typeof TWO_HOURS_MS>().not.toExtend<RateLimitHit['windowMs']>();

describe('conservation des compteurs de débit', () => {
  it('garde chaque compteur deux heures après le début de sa fenêtre', () => {
    expect(RATE_LIMIT_RETENTION_MS).toBe(TWO_HOURS_MS);
    expect(rateLimitCutoff(NOW)).toBe(NOW - TWO_HOURS_MS);
  });

  it('dépasse toute fenêtre déclarée : une ligne effacée a toujours sa fenêtre close', () => {
    expect(Math.max(...Object.values(RATE_LIMIT_WINDOWS))).toBeLessThan(RATE_LIMIT_RETENTION_MS);
  });
});

describe('runRateLimitRetention', () => {
  const at = (now: number): Clock => ({ now: () => now });

  const seeded = async () => {
    const limiter = createInMemoryRateLimiter();
    const minute = (key: string, now: number) =>
      limiter.hit({ key, limit: 3, windowMs: RATE_LIMIT_WINDOWS.minute, now });
    await minute('write:203.0.113.7', NOW - TWO_HOURS_MS - MINUTE_MS);
    await minute('auth:203.0.113.8', NOW - TWO_HOURS_MS);
    await limiter.hit({
      key: 'auth-email:9f86d081884c7d659a2feaa0c55ad015',
      limit: 3,
      windowMs: RATE_LIMIT_WINDOWS.hour,
      now: NOW - TWO_HOURS_MS - 1,
    });
    return { limiter, minute };
  };

  it('efface à l’heure de l’horloge les compteurs de plus de deux heures et rend leur nombre', async () => {
    const { limiter, minute } = await seeded();

    const report = await runRateLimitRetention({ limiter, clock: at(NOW) });

    expect(report).toEqual({ rateLimits: 2 });
    expect(await minute('auth:203.0.113.8', NOW - TWO_HOURS_MS)).toMatchObject({ remaining: 1 });
    expect(await minute('write:203.0.113.7', NOW - TWO_HOURS_MS - MINUTE_MS)).toMatchObject({
      remaining: 2,
    });
  });

  it('efface une milliseconde plus tard le compteur qui commençait à la borne', async () => {
    const { limiter } = await seeded();

    const report = await runRateLimitRetention({ limiter, clock: at(NOW + 1) });

    expect(report).toEqual({ rateLimits: 3 });
  });

  it('ne rend qu’un compte, nul quand rien n’a expiré', async () => {
    const limiter = createInMemoryRateLimiter();
    await limiter.hit({ key: 'write:203.0.113.7', limit: 3, windowMs: MINUTE_MS, now: NOW });

    expect(await runRateLimitRetention({ limiter, clock: at(NOW) })).toEqual({ rateLimits: 0 });
  });
});
