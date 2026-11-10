import { TestBed } from '@angular/core/testing';
import type { HttpTestingController } from '@angular/common/http/testing';
import { refuse } from '../../auth/testing/auth-page.harness';
import { WRITE_FAILURES, type WriteFailure } from '../../recipes/testing/write-failures';

export const LOCAL_FAVORITES_KEY = 'recetteflix_favorites_v1';

export const ACCOUNT_FAVORITES = { method: 'GET', url: '/api/me/favorites' };
export const MERGE_FAVORITES = { method: 'POST', url: '/api/me/favorites/merge' };
export const addFavorite = (id: string) => ({ method: 'PUT', url: `/api/me/favorites/${id}` });
export const removeFavorite = (id: string) => ({
  method: 'DELETE',
  url: `/api/me/favorites/${id}`,
});

export const MERGE_FAILED_MESSAGE =
  'Vos favoris de cet appareil n’ont pas pu être ajoutés à votre compte. Ils restent enregistrés sur cet appareil.';

export const FAVORITE_WRITE_FAILURES: readonly WriteFailure[] = [
  ...WRITE_FAILURES.filter(({ status }) => status !== 401),
  {
    label: '404 recette inconnue',
    reply: refuse(404, { type: 'about:blank', title: 'Introuvable', status: 404 }),
    status: 404,
    kind: 'error',
    message: 'La recette demandée est introuvable.',
  },
];

export const favoriteButtonName = (title: string): string => `Ma liste : ${title}`;

export const storedFavoriteIds = (): unknown => {
  const raw = localStorage.getItem(LOCAL_FAVORITES_KEY);
  return raw === null ? null : JSON.parse(raw);
};

export async function answerAccountFavorites(
  httpMock: HttpTestingController,
  recipeIds: readonly string[] = [],
): Promise<void> {
  TestBed.tick();
  await Promise.resolve();
  for (const req of httpMock.match(ACCOUNT_FAVORITES)) req.flush({ recipeIds });
}
