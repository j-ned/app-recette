import { isIP } from 'node:net';
import type { Context, MiddlewareHandler } from 'hono';
import { problem } from './problem.js';

export const RATE_LIMIT_WINDOWS = { minute: 60_000, hour: 3_600_000 } as const;

export type RateLimitWindowMs = (typeof RATE_LIMIT_WINDOWS)[keyof typeof RATE_LIMIT_WINDOWS];

/** Plus longue fenêtre + une heure de marge : une ligne plus ancienne a toujours sa fenêtre close. */
export const RATE_LIMIT_RETENTION_MS = 2 * RATE_LIMIT_WINDOWS.hour;

export const rateLimitCutoff = (nowMs: number): number => nowMs - RATE_LIMIT_RETENTION_MS;

export interface RateLimitHit {
  readonly key: string;
  readonly limit: number;
  readonly windowMs: RateLimitWindowMs;
  /** Instant courant (ms epoch), injecté pour des tests déterministes. */
  readonly now: number;
}

export interface RateLimitResult {
  readonly allowed: boolean;
  readonly remaining: number;
  /** Fin de la fenêtre courante (ms epoch). */
  readonly resetAt: number;
}

/** Fenêtre fixe : chaque appel compte, l'incrément doit être atomique côté implémentation. */
export interface RateLimiter {
  hit(request: RateLimitHit): Promise<RateLimitResult>;
}

/** Séparé de `RateLimiter` : le middleware n'a pas à pouvoir purger. */
export interface RateLimitRetention {
  /** Efface les compteurs dont la fenêtre a commencé avant `windowStart` ; rend leur nombre. */
  purgeBefore(windowStart: number): Promise<number>;
}

export interface Clock {
  now(): number;
}

export const systemClock: Clock = { now: () => Date.now() };

export function windowStartOf(now: number, windowMs: number): number {
  return Math.floor(now / windowMs) * windowMs;
}

export function toResult(count: number, limit: number, windowStart: number, windowMs: number) {
  return {
    allowed: count <= limit,
    remaining: Math.max(0, limit - count),
    resetAt: windowStart + windowMs,
  } satisfies RateLimitResult;
}

/** Pour le développement et les tests : en serverless, chaque instance aurait son compteur. */
export function createInMemoryRateLimiter(): RateLimiter & RateLimitRetention {
  const windows = new Map<string, { windowStart: number; count: number }>();
  return {
    hit({ key, limit, windowMs, now }) {
      const windowStart = windowStartOf(now, windowMs);
      const current = windows.get(key);
      const count = current?.windowStart === windowStart ? current.count + 1 : 1;
      windows.set(key, { windowStart, count });
      return Promise.resolve(toResult(count, limit, windowStart, windowMs));
    },
    purgeBefore(cutoff) {
      const expired = [...windows].filter(([, window]) => window.windowStart < cutoff);
      for (const [key] of expired) windows.delete(key);
      return Promise.resolve(expired.length);
    },
  };
}

/** `null` : l'origine de la requête n'est pas établie, elle ne doit entrer dans aucun budget. */
export type ClientIpResolver = (c: Context) => string | null;

export interface RateLimitOptions {
  readonly limiter: RateLimiter;
  readonly clock: Clock;
  readonly clientIp: ClientIpResolver;
  /** Préfixe de clé : sépare les budgets (import, écritures…). */
  readonly bucket: string;
  readonly limit: number;
  readonly windowMs: RateLimitWindowMs;
}

export function rateLimit(options: RateLimitOptions): MiddlewareHandler {
  return async (c, next) => {
    const ip = options.clientIp(c);
    // Sans origine établie, compter sous une clé commune laisserait un seul client épuiser le budget de tous.
    if (ip === null) return problem(c, { title: 'Requête refusée', status: 400 });
    const now = options.clock.now();
    const result = await options.limiter.hit({
      key: `${options.bucket}:${ip}`,
      limit: options.limit,
      windowMs: options.windowMs,
      now,
    });
    c.header('RateLimit-Limit', String(options.limit));
    c.header('RateLimit-Remaining', String(result.remaining));
    if (!result.allowed) {
      c.header('Retry-After', String(Math.max(1, Math.ceil((result.resetAt - now) / 1000))));
      return problem(c, { title: 'Trop de requêtes', status: 429 });
    }
    await next();
    return undefined;
  };
}

/**
 * IP client lue dans un en-tête que seul un proxy de confiance pose (`cf-connecting-ip` derrière
 * le tunnel Cloudflare) ; falsifiable si le serveur est joignable sans passer par ce proxy.
 * Une valeur absente ou qui n'est pas une adresse signale une requête arrivée hors du proxy.
 */
export function headerClientIp(header: string): ClientIpResolver {
  return (c) => {
    const value = c.req.header(header)?.trim().toLowerCase();
    return value !== undefined && isIP(value) !== 0 ? value : null;
  };
}

/**
 * IP client derrière un proxy de confiance qui écrase X-Forwarded-For (Caddy par défaut, nginx avec
 * `$remote_addr`) ; à n'utiliser
 * que derrière un tel proxy, sinon l'en-tête est falsifiable par le client.
 */
export function forwardedClientIp(c: Context): string {
  const forwarded = c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || c.req.header('x-real-ip') || 'inconnue';
}
