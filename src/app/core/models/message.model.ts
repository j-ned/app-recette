import * as z from 'zod';
import { RecipeSchema } from './recipe.model.js';

const MESSAGE_BODY_MAX = 1000;
const MESSAGE_EXCERPT_MAX = 120;
const CONVERSATION_PAGE_DEFAULT = 20;
const THREAD_PAGE_DEFAULT = 30;
const PAGE_MAX = 50;

// `length` compte en unités UTF-16, plus strict que `max` de Zod et `char_length` (points de code).
export const MessageBodySchema = z
  .string()
  .trim()
  .min(1, 'Écrivez votre message.')
  .refine(
    (body) => body.length <= MESSAGE_BODY_MAX,
    'Le message ne doit pas dépasser 1 000 caractères.',
  )
  // Postgres refuse le caractère NUL dans un `text` : on le rejette au bord plutôt qu'en 500.
  .refine((body) => !body.includes('\u0000'), 'Le message contient un caractère invalide.');

export const SendMessageSchema = z
  .object({
    body: MessageBodySchema,
    recipeId: z.string().min(1).max(128).nullable().default(null),
  })
  .readonly();

export type SendMessageInput = z.infer<typeof SendMessageSchema>;

export const OpenConversationSchema = z.object({ recipientId: z.string().min(1).max(128) });

export const ConversationRefSchema = z.object({ id: z.uuid() }).readonly();

/** Seule une recette lisible par le lecteur expose son identifiant ; `null` : aucune recette citée. */
export const CitationSchema = z
  .discriminatedUnion('kind', [
    z.object({ kind: z.literal('recipe'), recipeId: z.string() }).readonly(),
    z.object({ kind: z.literal('unavailable') }).readonly(),
  ])
  .nullable();

export type Citation = z.infer<typeof CitationSchema>;

export const MessageSchema = z
  .object({
    id: z.uuid(),
    body: z.string(),
    sentAt: z.iso.datetime(),
    fromViewer: z.boolean(),
    citation: CitationSchema,
  })
  .readonly();

export type Message = z.infer<typeof MessageSchema>;

const ConversationHeaderSchema = z
  .object({ id: z.uuid(), correspondentName: z.string(), canWrite: z.boolean() })
  .readonly();

/** Messages du plus récent au plus ancien ; `recipes` : les recettes citées que le lecteur peut lire, chacune une fois. */
export const ThreadPageSchema = z
  .object({
    conversation: ConversationHeaderSchema,
    items: z.array(MessageSchema).max(PAGE_MAX).readonly(),
    recipes: z.array(RecipeSchema).readonly(),
    nextCursor: z.string().nullable(),
  })
  .readonly();

export type ThreadPage = z.infer<typeof ThreadPageSchema>;

export const SentMessageSchema = z
  .object({ item: MessageSchema, recipes: z.array(RecipeSchema).max(1).readonly() })
  .readonly();

export type SentMessage = z.infer<typeof SentMessageSchema>;

const pageQuery = (defaultLimit: number) =>
  z.object({
    cursor: z.string().min(1).max(200).optional(),
    limit: z.coerce.number().int().min(1).max(PAGE_MAX).default(defaultLimit),
  });

export const ThreadQuerySchema = pageQuery(THREAD_PAGE_DEFAULT);

export const ConversationListQuerySchema = pageQuery(CONVERSATION_PAGE_DEFAULT);

export const ConversationSummarySchema = z
  .object({
    id: z.uuid(),
    correspondentName: z.string(),
    lastMessage: z
      .object({
        excerpt: z.string().max(MESSAGE_EXCERPT_MAX),
        sentAt: z.iso.datetime(),
        fromViewer: z.boolean(),
      })
      .readonly(),
    unread: z.boolean(),
  })
  .readonly();

export type ConversationSummary = z.infer<typeof ConversationSummarySchema>;

/** Conversations par dernier message, la plus récente en tête. */
export const ConversationListPageSchema = z
  .object({
    items: z.array(ConversationSummarySchema).max(PAGE_MAX).readonly(),
    nextCursor: z.string().nullable(),
  })
  .readonly();

export type ConversationListPage = z.infer<typeof ConversationListPageSchema>;

export const MarkReadSchema = z.object({ through: z.iso.datetime() });
