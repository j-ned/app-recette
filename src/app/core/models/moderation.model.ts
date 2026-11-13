import * as z from 'zod';

/** Lecture par fusion de `page × 20` lignes par type : la borne plafonne ce que lit une requête. */
export const HIDDEN_CONTENT_MAX_PAGE = 50;

/** `authorName: null` sur une recette : recette de démonstration, sans auteur. */
export const HiddenContentSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('recipe'),
    id: z.string().min(1),
    title: z.string(),
    authorName: z.string().nullable(),
    hiddenAt: z.iso.datetime(),
  }),
  z.object({
    kind: z.literal('comment'),
    id: z.string().min(1),
    recipeId: z.string().min(1),
    excerpt: z.string(),
    authorName: z.string(),
    hiddenAt: z.iso.datetime(),
  }),
]);

export type HiddenContent = Readonly<z.infer<typeof HiddenContentSchema>>;

export const HiddenContentPageSchema = z.object({
  items: z.array(HiddenContentSchema).readonly(),
  total: z.number().int().min(0),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
});

export type HiddenContentPage = Readonly<z.infer<typeof HiddenContentPageSchema>>;

export const HiddenContentQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(HIDDEN_CONTENT_MAX_PAGE).default(1),
});
