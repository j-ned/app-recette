import { drizzle } from 'drizzle-orm/pglite';
import { Hono } from 'hono';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDrizzleRateLimiter } from './db/drizzle-rate-limiter.js';
import type { AppDatabase } from './db/drizzle-store.js';
import * as schema from './db/schema.js';
import {
  createInMemoryRateLimiter,
  headerClientIp,
  RATE_LIMIT_WINDOWS,
  rateLimit,
  rateLimitCutoff,
  type RateLimiter,
  type RateLimitRetention,
} from './rate-limit.js';
import { migratedPglite } from './testing/pglite.js';

const WINDOW_MS = 60_000;
const T0 = Date.UTC(2026, 10, 6, 12, 0, 0);

interface Harness {
  readonly limiter: RateLimiter & RateLimitRetention;
  readonly dispose: () => Promise<void>;
}

const harnesses: Record<string, () => Promise<Harness>> = {
  mémoire: () =>
    Promise.resolve({ limiter: createInMemoryRateLimiter(), dispose: () => Promise.resolve() }),
  'Postgres (Drizzle)': async () => {
    const client = await migratedPglite();
    const db = drizzle({ client, schema });
    return { limiter: createDrizzleRateLimiter(db), dispose: () => client.close() };
  },
};

describe.each(Object.entries(harnesses))('RateLimiter — %s', (_name, makeHarness) => {
  let harness: Harness;

  beforeEach(async () => {
    harness = await makeHarness();
  });

  afterEach(async () => {
    await harness.dispose();
  });

  const hit = (key: string, now: number) =>
    harness.limiter.hit({ key, limit: 3, windowMs: WINDOW_MS, now });

  const hitHourly = (key: string, now: number) =>
    harness.limiter.hit({ key, limit: 3, windowMs: RATE_LIMIT_WINDOWS.hour, now });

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

  describe('purgeBefore', () => {
    it('efface les compteurs dont la fenêtre a commencé avant la borne et rend leur nombre exact', async () => {
      await hit('write:203.0.113.7', T0);
      await hit('auth:203.0.113.8', T0 + 1);
      await hitHourly('auth-email:9f86d081884c7d659a2feaa0c55ad015', T0);
      await hit('write:203.0.113.9', T0 + WINDOW_MS);

      expect(await harness.limiter.purgeBefore(T0 + WINDOW_MS)).toBe(3);
    });

    it('garde le compteur dont la fenêtre commence exactement à la borne', async () => {
      await hit('write:203.0.113.9', T0 + WINDOW_MS);
      await hit('write:203.0.113.9', T0 + WINDOW_MS);

      expect(await harness.limiter.purgeBefore(T0 + WINDOW_MS)).toBe(0);
      expect(await hit('write:203.0.113.9', T0 + WINDOW_MS)).toMatchObject({
        allowed: true,
        remaining: 0,
      });
    });

    it('efface le compteur dont la fenêtre a commencé une milliseconde avant la borne', async () => {
      await hit('write:203.0.113.7', T0);

      expect(await harness.limiter.purgeBefore(T0 + 1)).toBe(1);
    });

    it('fait repartir à 1 un compteur effacé, même dans sa fenêtre d’origine', async () => {
      await hit('write:203.0.113.7', T0);
      await hit('write:203.0.113.7', T0);

      await harness.limiter.purgeBefore(T0 + 1);

      expect(await hit('write:203.0.113.7', T0)).toMatchObject({ allowed: true, remaining: 2 });
    });

    it('ne libère aucune limite en cours : une requête limitée juste après la purge reste refusée', async () => {
      const now = T0 + RATE_LIMIT_WINDOWS.hour - 1;
      for (let i = 0; i < 3; i++) await hit('auth:203.0.113.7', now);
      await hitHourly('auth-email:9f86d081884c7d659a2feaa0c55ad015', T0);
      await hitHourly('auth-email:9f86d081884c7d659a2feaa0c55ad015', now);

      expect(await harness.limiter.purgeBefore(rateLimitCutoff(now))).toBe(0);
      expect(await hit('auth:203.0.113.7', now)).toMatchObject({ allowed: false, remaining: 0 });
      expect(await hitHourly('auth-email:9f86d081884c7d659a2feaa0c55ad015', now)).toMatchObject({
        allowed: true,
        remaining: 0,
      });
    });

    it('rend 0 quand il n’y a aucun compteur', async () => {
      expect(await harness.limiter.purgeBefore(T0)).toBe(0);
    });
  });
});

describe('RateLimitRetention — Postgres (Drizzle)', () => {
  let close: () => Promise<void>;
  let db: AppDatabase;
  let limiter: RateLimiter & RateLimitRetention;
  const queries: string[] = [];

  beforeEach(async () => {
    const client = await migratedPglite();
    close = () => client.close();
    db = drizzle({
      client,
      schema,
      logger: {
        logQuery: (query) => {
          queries.push(query);
        },
      },
    });
    limiter = createDrizzleRateLimiter(db);
    for (let i = 0; i < 5; i++) {
      await limiter.hit({
        key: `write:198.51.100.${String(i)}`,
        limit: 3,
        windowMs: WINDOW_MS,
        now: T0,
      });
    }
    await limiter.hit({
      key: 'write:203.0.113.9',
      limit: 3,
      windowMs: WINDOW_MS,
      now: T0 + WINDOW_MS,
    });
    queries.length = 0;
  });

  afterEach(async () => {
    await close();
  });

  it('efface en une seule instruction, bornée sur le début de fenêtre, sans relire les clés', async () => {
    expect(await limiter.purgeBefore(T0 + WINDOW_MS)).toBe(5);

    expect(queries).toHaveLength(1);
    expect(queries[0]).toMatch(/delete from "?rate_limits"?/i);
    expect(queries[0]).toMatch(/"?window_start"?\s*<\s*\$1/i);
  });

  it('ne laisse en base que les compteurs de fenêtre non close', async () => {
    await limiter.purgeBefore(T0 + WINDOW_MS);

    expect(await db.select().from(schema.rateLimits)).toEqual([
      { key: 'write:203.0.113.9', windowStart: T0 + WINDOW_MS, count: 1 },
    ]);
  });
});

describe('IP cliente lue dans l’en-tête du proxy de confiance', () => {
  const appBehindProxy = () => {
    const seen: string[] = [];
    const limiter = createInMemoryRateLimiter();
    const app = new Hono()
      .use(
        rateLimit({
          limiter: {
            hit: (request) => {
              seen.push(request.key);
              return limiter.hit(request);
            },
          },
          clock: { now: () => T0 },
          clientIp: headerClientIp('cf-connecting-ip'),
          bucket: 'auth',
          limit: 2,
          windowMs: RATE_LIMIT_WINDOWS.minute,
        }),
      )
      .post('/connexion', (c) => c.json({ ok: true }));
    const attempt = (ip?: string) =>
      app.request('/connexion', {
        method: 'POST',
        headers: ip === undefined ? {} : { 'cf-connecting-ip': ip },
      });
    return { attempt, seen };
  };

  it.each([
    ['IPv4', '203.0.113.7', 'auth:203.0.113.7'],
    ['IPv6', '2001:db8::1', 'auth:2001:db8::1'],
    ['IPv6 en majuscules, ramenée à une seule écriture', '2001:DB8::1', 'auth:2001:db8::1'],
    ['entourée d’espaces', ' 203.0.113.7 ', 'auth:203.0.113.7'],
  ])('compte sous l’adresse du visiteur : %s', async (_cas, ip, key) => {
    const { attempt, seen } = appBehindProxy();

    const res = await attempt(ip);

    expect(res.status).toBe(200);
    expect(seen).toEqual([key]);
  });

  it.each([
    ['sans l’en-tête', undefined],
    ['avec un en-tête vide', ''],
    ['avec une valeur qui n’est pas une adresse', 'pas-une-adresse'],
    ['avec une liste d’adresses', '203.0.113.7, 198.51.100.4'],
    ['avec une adresse suivie d’un port', '203.0.113.7:443'],
    ['avec une valeur démesurée', 'a'.repeat(5000)],
  ])('refuse 400 une requête %s, sans ouvrir de compteur', async (_cas, ip) => {
    const { attempt, seen } = appBehindProxy();

    const res = await attempt(ip);

    expect(res.status).toBe(400);
    expect(res.headers.get('content-type')).toContain('application/problem+json');
    expect(seen).toEqual([]);
  });

  it('ne laisse pas des requêtes sans en-tête épuiser un budget commun', async () => {
    const { attempt } = appBehindProxy();
    for (let n = 0; n < 5; n++) await attempt();

    expect((await attempt('203.0.113.7')).status).toBe(200);
  });
});
