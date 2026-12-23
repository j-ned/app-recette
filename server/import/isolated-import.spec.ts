import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ImportFailure, ImportSaturatedError } from '../errors.js';
import { isolatedImporter } from './isolated-import.js';

const workerPath = fileURLToPath(
  new URL('../testing/import-workers/fake-worker.mjs', import.meta.url),
);

/** Processus d'import encore en vie, lus dans /proc : un processus tué n'y figure plus. */
function liveWorkers(): number {
  return readdirSync('/proc').filter((entry) => {
    if (!/^\d+$/.test(entry)) return false;
    try {
      return readFileSync(`/proc/${entry}/cmdline`, 'utf8').includes(workerPath);
    } catch (error) {
      // Le processus a disparu entre la liste et la lecture : il n'est plus en vie.
      if (error instanceof Error && 'code' in error) return false;
      throw error;
    }
  }).length;
}

describe("import isolé dans un processus à part (page hostile, serveur de l'application intact)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('rend la recette extraite par le processus', async () => {
    const importRecipe = isolatedImporter({ workerPath });

    const recipe = await importRecipe('essai:recette');

    expect(recipe.title).toBe('Tarte aux pommes');
    expect(recipe.ingredients).toEqual([{ name: 'Farine', amount: '250 g' }]);
  });

  it('accepte une recette dont le site ne donne ni ingrédients ni étapes', async () => {
    const importRecipe = isolatedImporter({ workerPath });

    await expect(importRecipe('essai:incomplete')).resolves.toMatchObject({
      title: 'Bûche',
      ingredients: [],
      steps: [],
    });
  });

  it("relaie le refus du processus en ImportFailure, avec son message pour l'utilisateur", async () => {
    const importRecipe = isolatedImporter({ workerPath });

    const refused = importRecipe('essai:refus');

    await expect(refused).rejects.toBeInstanceOf(ImportFailure);
    await expect(refused).rejects.toThrow('Adresse de destination non autorisée');
  });

  it("ne transmet au processus aucune variable d'environnement du serveur", async () => {
    vi.stubEnv('DATABASE_URL', 'postgres://secret');
    vi.stubEnv('BETTER_AUTH_SECRET', 'secret');
    const importRecipe = isolatedImporter({ workerPath });

    const recipe = await importRecipe('essai:environnement');

    expect(recipe.title).toBe('variables:[]');
  });

  it('interdit au processus de lire un fichier hors de son dossier', async () => {
    const importRecipe = isolatedImporter({ workerPath });

    const recipe = await importRecipe('essai:lecture');

    expect(recipe.title).toBe('lecture refusée ERR_ACCESS_DENIED');
  });

  it.each(['boucle', 'attente'])(
    'tue le processus qui dépasse le délai (%s) et répond par une ImportFailure',
    async (behaviour) => {
      const importRecipe = isolatedImporter({ workerPath, timeoutMs: 300 });

      await expect(importRecipe(`essai:${behaviour}`)).rejects.toThrow(
        new ImportFailure('L’import a pris trop de temps'),
      );

      expect(liveWorkers()).toBe(0);
    },
  );

  it('tue le processus dont la réponse dépasse la taille admise', async () => {
    const importRecipe = isolatedImporter({ workerPath });

    await expect(importRecipe('essai:deluge')).rejects.toBeInstanceOf(ImportFailure);

    expect(liveWorkers()).toBe(0);
  });

  it.each(['charabia', 'forme', 'plantage'])(
    "refuse une réponse inexploitable (%s) sans la laisser atteindre l'application",
    async (behaviour) => {
      const importRecipe = isolatedImporter({ workerPath });

      await expect(importRecipe(`essai:${behaviour}`)).rejects.toThrow(
        new ImportFailure('La page n’a pas pu être analysée'),
      );
    },
  );

  it('refuse un import de plus quand la limite de processus simultanés est atteinte, puis la libère', async () => {
    const importRecipe = isolatedImporter({ workerPath, timeoutMs: 300, maxConcurrent: 1 });

    const slow = importRecipe('essai:attente');
    await expect(importRecipe('essai:recette')).rejects.toBeInstanceOf(ImportSaturatedError);
    await expect(slow).rejects.toBeInstanceOf(ImportFailure);

    await expect(importRecipe('essai:recette')).resolves.toMatchObject({
      title: 'Tarte aux pommes',
    });
  });

  it("signale une panne, pas un refus d'import, quand le processus ne peut pas démarrer", async () => {
    const importRecipe = isolatedImporter({ workerPath, command: '/nonexistent/node' });

    const failed = importRecipe('essai:recette');

    await expect(failed).rejects.toThrow('Processus d’import indisponible');
    await expect(failed).rejects.not.toBeInstanceOf(ImportFailure);
  });
});
