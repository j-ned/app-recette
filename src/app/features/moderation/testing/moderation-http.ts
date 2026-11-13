import type { HttpRequest } from '@angular/common/http';
import type * as z from 'zod';
import { ADMIN_PAGE_SIZE } from '../../../core/models/admin-account.model';
import type { HiddenContentSchema } from '../../../core/models/moderation.model';
import type { Reply } from '../../auth/testing/auth-page.harness';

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

const ADMIN_PATH = '/api/admin';
const HIDDEN_PATH = `${ADMIN_PATH}/hidden`;

const urlOf = (req: HttpRequest<unknown>): URL => new URL(req.urlWithParams, 'http://localhost');

export const isHiddenContentRead = (req: HttpRequest<unknown>): boolean =>
  req.method === 'GET' && urlOf(req).pathname === HIDDEN_PATH;

export const hiddenContentQueryOf = (req: HttpRequest<unknown>): Record<string, string> =>
  Object.fromEntries(urlOf(req).searchParams);

export const serveHiddenContent =
  (page: HiddenContentPage): Reply =>
  (req) => {
    req.flush(page);
  };

const recipePathOf = (id: string): string => `${ADMIN_PATH}/recipes/${encodeURIComponent(id)}`;
const commentPathOf = (id: string): string => `${ADMIN_PATH}/comments/${encodeURIComponent(id)}`;

export const hideRecipe = (id: string) => ({ method: 'PUT', url: `${recipePathOf(id)}/hidden` });
export const restoreRecipe = (id: string) => ({
  method: 'DELETE',
  url: `${recipePathOf(id)}/hidden`,
});
export const adminDeleteRecipe = (id: string) => ({ method: 'DELETE', url: recipePathOf(id) });

export const hideComment = (id: string) => ({ method: 'PUT', url: `${commentPathOf(id)}/hidden` });
export const restoreComment = (id: string) => ({
  method: 'DELETE',
  url: `${commentPathOf(id)}/hidden`,
});
export const adminDeleteComment = (id: string) => ({ method: 'DELETE', url: commentPathOf(id) });
