import * as z from 'zod';

const MESSAGE_BODY_MAX = 1000;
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

export const MessageSchema = z
  .object({
    id: z.uuid(),
    body: z.string(),
    sentAt: z.iso.datetime(),
    fromViewer: z.boolean(),
  })
  .readonly();

export type Message = z.infer<typeof MessageSchema>;

const ConversationHeaderSchema = z
  .object({ id: z.uuid(), correspondentName: z.string(), canWrite: z.boolean() })
  .readonly();

/** Messages du plus récent au plus ancien. */
export const ThreadPageSchema = z
  .object({
    conversation: ConversationHeaderSchema,
    items: z.array(MessageSchema).max(PAGE_MAX).readonly(),
    nextCursor: z.string().nullable(),
  })
  .readonly();

export type ThreadPage = z.infer<typeof ThreadPageSchema>;

export const SentMessageSchema = z.object({ item: MessageSchema }).readonly();

export const ThreadQuerySchema = z.object({
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(PAGE_MAX).default(THREAD_PAGE_DEFAULT),
});
