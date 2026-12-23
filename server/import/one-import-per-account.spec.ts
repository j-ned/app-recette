import { describe, expect, it, vi } from 'vitest';
import type { CreateRecipeInput } from '../../src/app/core/models/recipe.model.js';
import { UserIdSchema } from '../auth/auth-service.js';
import { ImportAlreadyRunningError, ImportFailure } from '../errors.js';
import { deferred } from '../testing/deferred.js';
import { aCreateRecipeInput } from '../testing/recipe-builder.js';
import { oneImportPerAccount } from './one-import-per-account.js';

const URL_PAGE = 'https://www.marmiton.org/x';
const ANA = UserIdSchema.parse('ana');
const BOB = UserIdSchema.parse('bob');

describe('un import à la fois par compte', () => {
  it('laisse un autre compte importer pendant un import en cours', async () => {
    const pending = deferred<CreateRecipeInput>();
    const importRecipe = vi
      .fn<(url: string) => Promise<CreateRecipeInput>>()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValue(aCreateRecipeInput());
    const importFor = oneImportPerAccount(importRecipe);

    const ana = importFor(ANA, URL_PAGE);
    await expect(importFor(ANA, URL_PAGE)).rejects.toBeInstanceOf(ImportAlreadyRunningError);
    await expect(importFor(BOB, URL_PAGE)).resolves.toEqual(aCreateRecipeInput());
    pending.resolve(aCreateRecipeInput());
    await expect(ana).resolves.toEqual(aCreateRecipeInput());
  });

  it('rend sa place au compte dont l’import a échoué', async () => {
    const importRecipe = vi
      .fn<(url: string) => Promise<CreateRecipeInput>>()
      .mockRejectedValueOnce(new ImportFailure('Impossible de joindre le site'))
      .mockResolvedValue(aCreateRecipeInput());
    const importFor = oneImportPerAccount(importRecipe);

    await expect(importFor(ANA, URL_PAGE)).rejects.toBeInstanceOf(ImportFailure);

    await expect(importFor(ANA, URL_PAGE)).resolves.toEqual(aCreateRecipeInput());
  });
});
