import { FavoriteIdListSchema } from '../../../core/models/favorite.model';

export function toggleId(ids: ReadonlySet<string>, id: string): ReadonlySet<string> {
  return ids.has(id)
    ? new Set([...ids].filter((current) => current !== id))
    : new Set([...ids, id]);
}

export function parseFavoriteIds(raw: string | null): ReadonlySet<string> {
  if (raw === null || raw === '') return new Set();
  const parsed = FavoriteIdListSchema.safeParse(parseJson(raw));
  return new Set(parsed.success ? parsed.data : []);
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    // Une valeur illisible vaut une valeur invalide : le schéma la refuse en aval.
    return undefined;
  }
}
