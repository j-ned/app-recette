import type { Context } from 'hono';
import { randomBytes } from 'node:crypto';
import { eraseAccountData } from './account/account-erasure.js';
import { createApp } from './app.js';
import { createAuth } from './auth/auth.js';
import { emailSenderFor } from './auth/email.js';
import { createDatabase, pingDatabase } from './db/client.js';
import { createDrizzleCommentStore } from './db/drizzle-comment-store.js';
import { createDrizzleFavoriteStore } from './db/drizzle-favorite-store.js';
import { createDrizzleGroupStore } from './db/drizzle-group-store.js';
import { createDrizzleMessageStore } from './db/drizzle-message-store.js';
import { createDrizzleRateLimiter } from './db/drizzle-rate-limiter.js';
import { createDrizzleStore } from './db/drizzle-store.js';
import { createDrizzleUploadStore } from './db/drizzle-upload-store.js';
import { createDrizzleVoteStore } from './db/drizzle-vote-store.js';
import { poolTransactions } from './db/transactions.js';
import type { ServerEnv } from './env.js';
import { createInMemoryFavoriteStore } from './favorites/favorite-store.js';
import { createInMemoryCommentStore } from './feedback/comment-store.js';
import { createInMemoryVoteStore } from './feedback/vote-store.js';
import { createInMemoryRecipesAndGroups } from './groups/in-memory-recipes-and-groups.js';
import { createPhotoLibrary } from './images/photo-library.js';
import { createR2ImageStorage } from './images/r2-image-storage.js';
import { createInMemoryUploadStore } from './images/upload-store.js';
import { isolatedImporter } from './import/isolated-import.js';
import { importRecipeFromUrl } from './importer.js';
import { createInMemoryMessageStore } from './messages/message-store.js';
import {
  createInMemoryRateLimiter,
  forwardedClientIp,
  headerClientIp,
  systemClock,
} from './rate-limit.js';
import { consoleSecurityLog } from './security-log.js';

function inMemoryPersistence() {
  const { store, groups } = createInMemoryRecipesAndGroups();
  return { store, groups, messages: createInMemoryMessageStore(groups) };
}

export interface ComposeOptions {
  readonly env: ServerEnv;
  readonly fetch: typeof globalThis.fetch;
  /** IP lue sur la socket quand aucun proxy de confiance ne pose X-Forwarded-For. */
  readonly clientIp: (c: Context) => string;
  /**
   * Script du processus d'import (serveur construit) : l'import d'URL y est isolé, sans base ni
   * secrets. Absent, l'import tourne dans le processus du serveur (développement, tests).
   */
  readonly importWorkerPath?: string;
}

/** Assemble l'API à partir de l'environnement validé : utilisé par le serveur Node. */
export function composeApp({ env, fetch, clientIp, importWorkerPath }: ComposeOptions) {
  const db = env.databaseUrl ? createDatabase(env.databaseUrl, 'request') : undefined;
  const rateLimiter = db ? createDrizzleRateLimiter(db) : createInMemoryRateLimiter();
  const transact = db ? poolTransactions(db) : undefined;
  const { store, groups, messages } =
    db && transact
      ? {
          store: createDrizzleStore(db, transact),
          groups: createDrizzleGroupStore(db, transact),
          messages: createDrizzleMessageStore(db),
        }
      : inMemoryPersistence();
  const favorites = db ? createDrizzleFavoriteStore(db) : createInMemoryFavoriteStore(store);
  const votes = db ? createDrizzleVoteStore(db) : createInMemoryVoteStore(store);
  const comments = db ? createDrizzleCommentStore(db) : createInMemoryCommentStore(store);
  const photos = env.r2
    ? createPhotoLibrary({
        storage: createR2ImageStorage({ r2: env.r2, fetch }),
        uploads: db ? createDrizzleUploadStore(db) : createInMemoryUploadStore(),
        clock: systemClock,
        publicBaseUrl: env.r2.publicBaseUrl,
      })
    : undefined;

  if (!env.betterAuthSecret) {
    console.warn(
      'Auth : secret éphémère (aucun BETTER_AUTH_SECRET), sessions perdues au redémarrage',
    );
  }

  const auth = createAuth({
    database: db ? { kind: 'drizzle', db } : { kind: 'memory' },
    secret: env.betterAuthSecret ?? randomBytes(32).toString('base64url'),
    baseURL: env.betterAuthUrl,
    trustedOrigins: env.allowedOrigins,
    stage: env.stage,
    emailSender: emailSenderFor(env, fetch),
    google: env.google,
    rateLimiter,
    clock: systemClock,
    eraseAccountData: eraseAccountData({
      recipes: store,
      favorites,
      comments,
      votes,
      photos,
      groups,
      messages,
      clock: systemClock,
    }),
  });

  return createApp({
    store,
    favorites,
    votes,
    comments,
    groups,
    messages,
    rateLimiter,
    importRecipe: importWorkerPath
      ? isolatedImporter({ workerPath: importWorkerPath })
      : (url) => importRecipeFromUrl(url),
    allowedOrigins: env.allowedOrigins,
    clock: systemClock,
    clientIp: env.clientIpHeader
      ? headerClientIp(env.clientIpHeader)
      : env.trustProxy
        ? forwardedClientIp
        : clientIp,
    securityLog: consoleSecurityLog,
    ready: db ? () => pingDatabase(db) : () => Promise.resolve(),
    auth,
    photos,
  });
}
