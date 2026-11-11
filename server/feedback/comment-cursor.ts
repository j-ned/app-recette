import { z } from 'zod';

const CommentCursorSchema = z
  .object({ createdAt: z.iso.datetime(), id: z.string().min(1).max(128) })
  .readonly();

export type CommentCursor = z.infer<typeof CommentCursorSchema>;

const BASE64URL = /^[A-Za-z0-9_-]+$/;

export function encodeCursor(cursor: CommentCursor): string {
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

/** `null` pour tout jeton qui ne désigne pas une position valide. */
export function decodeCursor(token: string): CommentCursor | null {
  if (!BASE64URL.test(token)) return null;
  let json: unknown;
  try {
    json = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
  } catch {
    // guardrail-allow: un jeton qui n'est pas du JSON est un curseur invalide, signalé par `null`.
    return null;
  }
  const parsed = CommentCursorSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}
