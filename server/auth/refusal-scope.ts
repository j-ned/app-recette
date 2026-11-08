import { AsyncLocalStorage } from 'node:async_hooks';

interface RefusalScope {
  userId?: string;
}

// La politique s'exécute dans Better Auth, hors de Hono : le compte refusé lui remonte par la
// requête en cours, sans jamais sortir du serveur (ni en-tête, ni corps de réponse).
const scopes = new AsyncLocalStorage<RefusalScope>();

/** Exécute `run` en recueillant l'identifiant du compte que la politique y refuse. */
export async function collectRefusedUser(
  run: () => Promise<void>,
): Promise<{ readonly refusedUserId: string | undefined }> {
  const scope: RefusalScope = {};
  await scopes.run(scope, run);
  return { refusedUserId: scope.userId };
}

export function noteRefusedUser(userId: string): void {
  const scope = scopes.getStore();
  if (scope !== undefined) scope.userId = userId;
}
