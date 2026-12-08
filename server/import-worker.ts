// Processus d'import : télécharge et analyse une page, loin du serveur. Lancé par
// `import/isolated-import.ts` sans variable d'environnement ni accès aux fichiers ; il lit sa demande
// sur l'entrée standard et écrit sa réponse sur la sortie standard, rien d'autre.
import { text } from 'node:stream/consumers';
import { ImportFailure } from './errors.js';
import { ImportRequestSchema, type ImportReply } from './import/import-protocol.js';
import { importRecipeFromUrl } from './importer.js';

async function replyTo(url: string): Promise<ImportReply> {
  try {
    return { outcome: 'imported', recipe: await importRecipeFromUrl(url) };
  } catch (error) {
    // Un refus attendu (URL interdite, site injoignable, page illisible) est une réponse ; le reste
    // fait échouer le processus, et le serveur le traite comme une page inexploitable.
    if (!(error instanceof ImportFailure)) throw error;
    return { outcome: 'refused', message: error.message.slice(0, 300) };
  }
}

const request = ImportRequestSchema.parse(JSON.parse(await text(process.stdin)));
process.stdout.write(JSON.stringify(await replyTo(request.url)));
