import * as z from 'zod';

const KeysetCursorSchema = z
  .object({ createdAt: z.iso.datetime(), id: z.string().min(1).max(128) })
  .readonly();

export type KeysetCursor = z.infer<typeof KeysetCursorSchema>;

const BASE64URL = /^[A-Za-z0-9_-]+$/;

export function encodeCursor(cursor: KeysetCursor): string {
  return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
}

/** `null` pour tout jeton qui ne désigne pas une position valide. */
export function decodeCursor(token: string): KeysetCursor | null {
  if (!BASE64URL.test(token)) return null;
  let json: unknown;
  try {
    json = JSON.parse(Buffer.from(token, 'base64url').toString('utf8'));
  } catch {
    // guardrail-allow: un jeton qui n'est pas du JSON est un curseur invalide, signalé par `null`.
    return null;
  }
  const parsed = KeysetCursorSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

type Positioned = Readonly<{ createdAt: string; id: string }>;

export type KeysetPageRequest = Readonly<{ after: KeysetCursor | null; limit: number }>;

export type KeysetPage<T> = Readonly<{
  items: readonly T[];
  /** Position du dernier élément rendu ; `null` quand il n'y a pas de suite. */
  next: KeysetCursor | null;
}>;

/** Du plus récent au plus ancien, départagés par identifiant décroissant (ordre de Postgres). */
export function newestFirst(a: Positioned, b: Positioned): number {
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
  if (a.id === b.id) return 0;
  return a.id < b.id ? 1 : -1;
}

/** Vrai pour un élément situé après `after` dans l'ordre `newestFirst`. */
export function isPast(item: Positioned, after: KeysetCursor): boolean {
  return newestFirst(after, item) < 0;
}

/** Coupe une lecture de `limit + 1` éléments en page et position de suite. */
export function toKeysetPage<T extends Positioned>(
  rows: readonly T[],
  limit: number,
): KeysetPage<T> {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return {
    items,
    next: rows.length > limit && last ? { createdAt: last.createdAt, id: last.id } : null,
  };
}
