import {
  type HiddenContent,
  HiddenContentSchema,
} from '../../src/app/core/models/moderation.model.js';
import { type AccountId, AccountIdSchema } from '../admin/account-administration.js';
import type { StoredComment } from '../feedback/comment-store.js';
import type { StoredRecipe } from '../store.js';

const EXCERPT_LENGTH = 120;

export type HiddenEntry =
  | { readonly kind: 'recipe'; readonly recipe: StoredRecipe }
  | { readonly kind: 'comment'; readonly comment: StoredComment };

type Hideable = Readonly<{ id: string; hiddenAt: string | null }>;

/** Compte en points de code : un émoji n'est jamais coupé en deux. */
export function excerptOf(body: string): string {
  const characters = Array.from(body.replace(/\s+/g, ' '));
  return characters.length <= EXCERPT_LENGTH
    ? characters.join('')
    : `${characters.slice(0, EXCERPT_LENGTH).join('')}…`;
}

const descending = (a: string, b: string): number => {
  if (a === b) return 0;
  return a < b ? 1 : -1;
};

const byHiddenAtDesc = (a: Hideable, b: Hideable): number =>
  descending(a.hiddenAt ?? '', b.hiddenAt ?? '');

/** Même ordre que l'index `(hidden_at DESC, id DESC)` des deux tables. */
export const newestHiddenFirst = (a: Hideable, b: Hideable): number =>
  byHiddenAtDesc(a, b) || descending(a.id, b.id);

const KIND_RANK = { recipe: 0, comment: 1 } as const;

const contentOf = (entry: HiddenEntry): Hideable =>
  entry.kind === 'recipe' ? entry.recipe : entry.comment;

const newestEntryFirst = (a: HiddenEntry, b: HiddenEntry): number =>
  byHiddenAtDesc(contentOf(a), contentOf(b)) ||
  KIND_RANK[a.kind] - KIND_RANK[b.kind] ||
  descending(contentOf(a).id, contentOf(b).id);

/** Chaque liste doit contenir au moins `offset + limit` lignes de son type pour que la page soit exacte. */
export function mergeHiddenPage(
  recipes: readonly StoredRecipe[],
  comments: readonly StoredComment[],
  { offset, limit }: Readonly<{ offset: number; limit: number }>,
): readonly HiddenEntry[] {
  return [
    ...recipes.map((recipe): HiddenEntry => ({ kind: 'recipe', recipe })),
    ...comments.map((comment): HiddenEntry => ({ kind: 'comment', comment })),
  ]
    .sort(newestEntryFirst)
    .slice(offset, offset + limit);
}

/** Extrait seulement : le texte complet d'un commentaire ne sort pas de la fiche. */
export function toHiddenContentView(
  entry: HiddenEntry,
  ownerNames: ReadonlyMap<AccountId, string>,
): HiddenContent {
  if (entry.kind === 'comment') {
    const { id, recipeId, body, authorName, hiddenAt } = entry.comment;
    return HiddenContentSchema.parse({
      kind: 'comment',
      id,
      recipeId,
      excerpt: excerptOf(body),
      authorName,
      hiddenAt,
    });
  }
  const { id, title, ownerId, hiddenAt } = entry.recipe;
  return HiddenContentSchema.parse({
    kind: 'recipe',
    id,
    title,
    authorName: ownerId === null ? null : (ownerNames.get(AccountIdSchema.parse(ownerId)) ?? ''),
    hiddenAt,
  });
}
