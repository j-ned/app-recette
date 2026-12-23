import type { CreateRecipeInput } from '../../src/app/core/models/recipe.model.js';
import type { UserId } from '../auth/auth-service.js';
import { ImportAlreadyRunningError } from '../errors.js';

/**
 * Un import à la fois par compte : des pages lentes demandées par une seule personne n'occupent pas
 * toutes les places d'import du serveur.
 */
export function oneImportPerAccount(
  importRecipe: (url: string) => Promise<CreateRecipeInput>,
): (account: UserId, url: string) => Promise<CreateRecipeInput> {
  const importing = new Set<UserId>();

  return async (account, url) => {
    if (importing.has(account)) throw new ImportAlreadyRunningError();
    importing.add(account);
    try {
      return await importRecipe(url);
    } finally {
      importing.delete(account);
    }
  };
}
