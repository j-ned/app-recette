import * as z from 'zod';
import { GROUP_NAME_MAX } from './group.model.js';

/** Qui peut lire une recette : tout le monde, les membres d'un groupe de l'auteur, ou l'auteur seul. */
export const RecipeVisibilitySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('public') }).readonly(),
  z
    .object({
      kind: z.literal('group'),
      groupId: z.uuid(),
      groupName: z.string().min(1).max(GROUP_NAME_MAX),
    })
    .readonly(),
  z.object({ kind: z.literal('private') }).readonly(),
]);

type RecipeVisibility = z.infer<typeof RecipeVisibilitySchema>;

export type RecipeVisibilityKind = RecipeVisibility['kind'];

/** Cible choisie par l'auteur ; une recette ne devient privée qu'en perdant son groupe. */
export const VisibleToSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('public') }).readonly(),
  z.object({ kind: z.literal('group'), groupId: z.uuid() }).readonly(),
]);

export type VisibleTo = z.infer<typeof VisibleToSchema>;

export const GroupRecipePageQuerySchema = z.object({
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(48).default(12),
});

/** Copie d'une recette publique de l'auteur : seul le groupe visé vient du client. */
export const RecipeCopyRequestSchema = z.object({ groupId: z.uuid() });
