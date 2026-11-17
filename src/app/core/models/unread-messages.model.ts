import * as z from 'zod';

export const UNREAD_CAP = 99;

/** `more` : au moins 100 non lus, le compte affiché restant plafonné. */
export const UnreadCountSchema = z
  .object({ count: z.number().int().min(0).max(UNREAD_CAP), more: z.boolean() })
  .readonly();

export type UnreadCount = z.infer<typeof UnreadCountSchema>;
