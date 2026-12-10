import { createApp, type AppDeps } from '../app.js';
import { type CreateAuthOptions, createAuth } from '../auth/auth.js';
import { createInMemoryFavoriteStore } from '../favorites/favorite-store.js';
import { createInMemoryCommentStore } from '../feedback/comment-store.js';
import { createInMemoryVoteStore } from '../feedback/vote-store.js';
import { createInMemoryRecipesAndGroups } from '../groups/in-memory-recipes-and-groups.js';
import { createInMemoryMessageStore } from '../messages/message-store.js';
import { createInMemoryRateLimiter, forwardedClientIp, systemClock } from '../rate-limit.js';
import { aCreateRecipeInput } from './recipe-builder.js';
import { RecordingEmailSender } from './recording-email-sender.js';
import { RecordingSecurityLog } from './recording-security-log.js';

export const TEST_ORIGIN = 'https://recette.example';

export interface TestApp {
  readonly app: ReturnType<typeof createApp>;
  readonly emails: RecordingEmailSender;
  readonly securityLog: RecordingSecurityLog;
}

interface TestAuthOptions {
  readonly google?: CreateAuthOptions['google'];
  readonly database?: CreateAuthOptions['database'];
  readonly eraseAccountData?: CreateAuthOptions['eraseAccountData'];
}

export function buildTestApp(
  overrides: Partial<AppDeps> = {},
  { google, database = { kind: 'memory' }, eraseAccountData }: TestAuthOptions = {},
): TestApp {
  const emails = new RecordingEmailSender();
  const securityLog = new RecordingSecurityLog();
  const memory = createInMemoryRecipesAndGroups();
  const store = overrides.store ?? memory.store;
  const rateLimiter = overrides.rateLimiter ?? createInMemoryRateLimiter();
  const clock = overrides.clock ?? systemClock;
  const app = createApp({
    store,
    favorites: createInMemoryFavoriteStore(store),
    votes: createInMemoryVoteStore(store),
    comments: createInMemoryCommentStore(store),
    groups: memory.groups,
    messages: createInMemoryMessageStore(memory.groups),
    importRecipe: () => Promise.resolve(aCreateRecipeInput()),
    allowedOrigins: [TEST_ORIGIN],
    rateLimiter,
    clock,
    clientIp: forwardedClientIp,
    securityLog,
    ready: () => Promise.resolve(),
    auth: createAuth({
      database,
      secret: 'test-secret-9f8e7d6c5b4a39281706f5e4d3c2b1a0',
      baseURL: TEST_ORIGIN,
      trustedOrigins: [TEST_ORIGIN],
      stage: 'local',
      emailSender: emails,
      rateLimiter,
      clock,
      ...(google === undefined ? {} : { google }),
      ...(eraseAccountData === undefined ? {} : { eraseAccountData }),
    }),
    ...overrides,
  });
  return { app, emails, securityLog };
}
