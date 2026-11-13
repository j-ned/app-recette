import * as z from 'zod';

export const CommentKindSchema = z.enum(['avis', 'suggestion']);

export type CommentKind = z.infer<typeof CommentKindSchema>;

// `max` compte en unités UTF-16, `char_length` en points de code : l'API n'accepte jamais ce que la base refuse.
export const CommentBodySchema = z
  .string()
  .trim()
  .min(1, 'Écrivez votre commentaire.')
  .max(500, 'Le commentaire ne doit pas dépasser 500 caractères.')
  // Postgres refuse le caractère NUL dans un `text` : on le rejette au bord plutôt qu'en 500.
  .refine((body) => !body.includes('\u0000'), 'Le commentaire contient un caractère invalide.');

const CommentFieldsSchema = z.object({ kind: CommentKindSchema, body: CommentBodySchema });

export const CreateCommentSchema = CommentFieldsSchema.readonly();

export type CreateCommentInput = z.infer<typeof CreateCommentSchema>;

export const UpdateCommentSchema = CommentFieldsSchema.partial()
  .refine((patch) => patch.kind !== undefined || patch.body !== undefined, 'Rien à modifier.')
  .readonly();

export type UpdateCommentInput = z.infer<typeof UpdateCommentSchema>;

export const RecipeCommentSchema = z
  .object({
    id: z.string(),
    kind: CommentKindSchema,
    body: z.string(),
    authorName: z.string(),
    createdAt: z.iso.datetime(),
    editedAt: z.iso.datetime().nullable(),
    canEdit: z.boolean(),
    canDelete: z.boolean(),
    hiddenAt: z.iso.datetime().nullable(),
  })
  .readonly();

export type RecipeComment = z.infer<typeof RecipeCommentSchema>;

export const CommentPageSchema = z
  .object({ items: z.array(RecipeCommentSchema).readonly(), nextCursor: z.string().nullable() })
  .readonly();

export type CommentPage = z.infer<typeof CommentPageSchema>;

export const CommentPageQuerySchema = z.object({
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});
