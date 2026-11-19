import { type Clock, rateLimitCutoff, type RateLimitRetention } from './rate-limit.js';

interface RateLimitRetentionDeps {
  readonly limiter: RateLimitRetention;
  readonly clock: Clock;
}

export async function runRateLimitRetention({
  limiter,
  clock,
}: RateLimitRetentionDeps): Promise<{ readonly rateLimits: number }> {
  return { rateLimits: await limiter.purgeBefore(rateLimitCutoff(clock.now())) };
}
