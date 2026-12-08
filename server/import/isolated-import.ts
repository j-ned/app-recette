import { spawn } from 'node:child_process';
import path from 'node:path';
import type { CreateRecipeInput } from '../../src/app/core/models/recipe.model.js';
import { ImportFailure } from '../errors.js';
import { ImportReplySchema, type ImportRequest } from './import-protocol.js';

export interface IsolatedImportOptions {
  /** Script du processus d'import ; il ne peut lire que son propre dossier. */
  readonly workerPath: string;
  /** Délai au-delà duquel le processus est tué, quoi qu'il fasse. */
  readonly timeoutMs?: number;
  readonly maxConcurrent?: number;
  /** Exécutable Node ; remplaçable uniquement en test. */
  readonly command?: string;
}

// Au-dessus du délai réseau de l'import (8 s) : la page lente est signalée par l'import lui-même,
// ce délai-ci n'arrête que l'analyse qui ne rend pas la main.
const DEFAULT_TIMEOUT_MS = 12_000;
const DEFAULT_MAX_CONCURRENT = 4;
const MAX_REPLY_BYTES = 1024 * 1024;
const WORKER_HEAP_MB = 128;

const UNUSABLE_REPLY = 'La page n’a pas pu être analysée';

function replyToRecipe(raw: string): CreateRecipeInput {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new ImportFailure(UNUSABLE_REPLY, { cause: error });
  }
  const reply = ImportReplySchema.safeParse(parsed);
  if (!reply.success) throw new ImportFailure(UNUSABLE_REPLY, { cause: reply.error });
  if (reply.data.outcome === 'refused') throw new ImportFailure(reply.data.message);
  return reply.data.recipe;
}

/**
 * Lance le processus et rend ce qu'il a écrit. Il démarre sans aucune variable d'environnement
 * (ni base, ni secrets), sans droit d'écrire, de lancer un processus ou de lire hors de son dossier,
 * et il est tué au délai ou dès que sa réponse dépasse la taille admise.
 */
function runWorker(
  url: string,
  options: Required<Pick<IsolatedImportOptions, 'workerPath' | 'timeoutMs' | 'command'>>,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      options.command,
      [
        '--permission',
        `--allow-fs-read=${path.dirname(options.workerPath)}`,
        `--max-old-space-size=${WORKER_HEAP_MB}`,
        options.workerPath,
      ],
      { env: {}, stdio: ['pipe', 'pipe', 'ignore'] },
    );

    const chunks: Buffer[] = [];
    let received = 0;
    let failure: Error | undefined;
    const stop = (reason: Error): void => {
      failure ??= reason;
      child.kill('SIGKILL');
    };
    const deadline = setTimeout(() => {
      stop(new ImportFailure('L’import a pris trop de temps'));
    }, options.timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      received += chunk.byteLength;
      if (received > MAX_REPLY_BYTES) {
        stop(new ImportFailure(UNUSABLE_REPLY));
        return;
      }
      chunks.push(chunk);
    });
    // Un processus mort avant d'avoir lu sa demande ferme son entrée : l'échec est celui de sa
    // réponse, lue à la fermeture.
    child.stdin.on('error', (error) => {
      failure ??= new ImportFailure(UNUSABLE_REPLY, { cause: error });
    });
    child.on('error', (error) => {
      failure = new Error('Processus d’import indisponible', { cause: error });
      clearTimeout(deadline);
      reject(failure);
    });
    child.on('close', () => {
      clearTimeout(deadline);
      if (failure) reject(failure);
      else resolve(Buffer.concat(chunks).toString('utf8'));
    });

    child.stdin.end(JSON.stringify({ url } satisfies ImportRequest));
  });
}

/**
 * Import d'une recette dans un processus à part : la page hostile est téléchargée et analysée
 * loin de la base et des secrets, et une analyse qui s'emballe ne bloque pas le serveur.
 */
export function isolatedImporter(
  options: IsolatedImportOptions,
): (url: string) => Promise<CreateRecipeInput> {
  const settings = {
    workerPath: options.workerPath,
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    command: options.command ?? process.execPath,
  };
  const maxConcurrent = options.maxConcurrent ?? DEFAULT_MAX_CONCURRENT;
  let running = 0;

  return async (url) => {
    if (running >= maxConcurrent) {
      throw new ImportFailure('Trop d’imports en cours, réessayez dans un instant');
    }
    running++;
    try {
      return replyToRecipe(await runWorker(url, settings));
    } finally {
      running--;
    }
  };
}
