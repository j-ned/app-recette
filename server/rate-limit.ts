import type { Context, MiddlewareHandler } from 'hono';
import { problem } from './problem.js';

export interface RateLimitHit {
  readonly key: string;
  readonly limit: number;
  readonly windowMs: number;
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
export function createInMemoryRateLimiter(): RateLimiter {
  const windows = new Map<string, { windowStart: number; count: number }>();
  return {
    hit({ key, limit, windowMs, now }) {
      const windowStart = windowStartOf(now, windowMs);
      const current = windows.get(key);
      const count = current?.windowStart === windowStart ? current.count + 1 : 1;
      windows.set(key, { windowStart, count });
      return Promise.resolve(toResult(count, limit, windowStart, windowMs));
    },
  };
}

export interface RateLimitOptions {
  readonly limiter: RateLimiter;
  readonly clock: Clock;
  readonly clientIp: (c: Context) => string;
  /** Préfixe de clé : sépare les budgets (import, écritures…). */
  readonly bucket: string;
  readonly limit: number;
  readonly windowMs: number;
}

export function rateLimit(options: RateLimitOptions): MiddlewareHandler {
  return async (c, next) => {
    const now = options.clock.now();
    const result = await options.limiter.hit({
      key: `${options.bucket}:${options.clientIp(c)}`,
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
 * IP client derrière un proxy de confiance (Vercel écrase X-Forwarded-For) ; à n'utiliser
 * que derrière un tel proxy, sinon l'en-tête est falsifiable par le client.
 */
export function forwardedClientIp(c: Context): string {
  const forwarded = c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded || c.req.header('x-real-ip') || 'inconnue';
}
