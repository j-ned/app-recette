import type { createAuthMiddleware } from 'better-auth/api';

/** Contexte d'un `hooks.after` : Better Auth n'en accepte qu'un, les politiques s'y enchaînent. */
export type AuthHookContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0];
