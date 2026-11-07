import { createApp, type AppDeps } from '../app';
import { createAuth } from '../auth/auth';
import { createInMemoryFavoriteStore } from '../favorites/favorite-store';
import { createInMemoryRateLimiter, forwardedClientIp, systemClock } from '../rate-limit';
import { createInMemoryStore } from '../store';
import { aCreateRecipeInput } from './recipe-builder';
import { RecordingEmailSender } from './recording-email-sender';

export const TEST_ORIGIN = 'https://recette.example';

export interface TestApp {
  readonly app: ReturnType<typeof createApp>;
  readonly emails: RecordingEmailSender;
}

export function buildTestApp(overrides: Partial<AppDeps> = {}): TestApp {
  const emails = new RecordingEmailSender();
  const store = overrides.store ?? createInMemoryStore();
  const rateLimiter = overrides.rateLimiter ?? createInMemoryRateLimiter();
  const clock = overrides.clock ?? systemClock;
  const app = createApp({
    store,
    favorites: createInMemoryFavoriteStore(store),
    importRecipe: () => Promise.resolve(aCreateRecipeInput()),
    allowedOrigins: [TEST_ORIGIN],
    rateLimiter,
    clock,
    clientIp: forwardedClientIp,
    auth: createAuth({
      database: { kind: 'memory' },
      secret: 'test-secret-9f8e7d6c5b4a39281706f5e4d3c2b1a0',
      baseURL: TEST_ORIGIN,
      trustedOrigins: [TEST_ORIGIN],
      stage: 'local',
      emailSender: emails,
      rateLimiter,
      clock,
    }),
    ...overrides,
  });
  return { app, emails };
}
