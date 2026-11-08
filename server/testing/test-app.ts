import { createApp, type AppDeps } from '../app.js';
import { type CreateAuthOptions, createAuth } from '../auth/auth.js';
import { createInMemoryFavoriteStore } from '../favorites/favorite-store.js';
import { createInMemoryRateLimiter, forwardedClientIp, systemClock } from '../rate-limit.js';
import { createInMemoryStore } from '../store.js';
import { aCreateRecipeInput } from './recipe-builder.js';
import { RecordingEmailSender } from './recording-email-sender.js';

export const TEST_ORIGIN = 'https://recette.example';

export interface TestApp {
  readonly app: ReturnType<typeof createApp>;
  readonly emails: RecordingEmailSender;
}

interface TestAuthOptions {
  readonly google?: CreateAuthOptions['google'];
}

export function buildTestApp(
  overrides: Partial<AppDeps> = {},
  { google }: TestAuthOptions = {},
): TestApp {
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
      ...(google === undefined ? {} : { google }),
    }),
    ...overrides,
  });
  return { app, emails };
}
