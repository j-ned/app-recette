import type { z } from 'zod';
import { ADMIN_PAGE_SIZE } from '../../../core/models/admin-account.model';
import type { HiddenContentSchema } from '../../../core/models/moderation.model';

type HiddenContent = z.infer<typeof HiddenContentSchema>;
type HiddenRecipe = Extract<HiddenContent, { kind: 'recipe' }>;
type HiddenComment = Extract<HiddenContent, { kind: 'comment' }>;

type HiddenContentPage = Readonly<{
  items: readonly HiddenContent[];
  total: number;
  page: number;
  pageSize: number;
}>;

export const aHiddenRecipe = (overrides: Partial<HiddenRecipe> = {}): HiddenRecipe => ({
  kind: 'recipe',
  id: 'recette-ana',
  title: 'Soupe d’Ana',
  authorName: 'Ana',
  hiddenAt: '2026-11-13T09:30:00.000Z',
  ...overrides,
});

export const aHiddenComment = (overrides: Partial<HiddenComment> = {}): HiddenComment => ({
  kind: 'comment',
  id: 'commentaire-bob',
  recipeId: 'recette-ana',
  excerpt: 'Trop sucré à mon goût.',
  authorName: 'Bob',
  hiddenAt: '2026-11-13T09:45:00.000Z',
  ...overrides,
});

export const aHiddenContentPage = (
  items: readonly HiddenContent[] = [aHiddenComment(), aHiddenRecipe()],
  overrides: Partial<Omit<HiddenContentPage, 'items'>> = {},
): HiddenContentPage => ({
  items,
  total: items.length,
  page: 1,
  pageSize: ADMIN_PAGE_SIZE,
  ...overrides,
});
