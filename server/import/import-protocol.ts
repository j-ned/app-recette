import { z } from 'zod';
import { ImportedRecipeSchema } from '../../src/app/core/models/recipe.model.js';

/** Demande écrite sur l'entrée standard du processus d'import. */
export const ImportRequestSchema = z.object({ url: z.string().min(1).max(2048) });
export type ImportRequest = z.infer<typeof ImportRequestSchema>;

/**
 * Réponse lue sur sa sortie standard. Elle vient d'un processus qui a analysé une page hostile :
 * l'application ne s'en sert qu'après ce schéma.
 */
export const ImportReplySchema = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('imported'), recipe: ImportedRecipeSchema }),
  z.object({ outcome: z.literal('refused'), message: z.string().max(300) }),
]);
export type ImportReply = z.infer<typeof ImportReplySchema>;
