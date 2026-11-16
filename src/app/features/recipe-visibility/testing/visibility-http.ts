import type { HttpRequest } from '@angular/common/http';
import { type Reply, refuse } from '../../auth/testing/auth-page.harness';

const VISIBILITY_PATH = /^\/api\/recipes\/[^/]+\/visibility$/;

const urlOf = (req: HttpRequest<unknown>): URL => new URL(req.urlWithParams, 'http://localhost');

export const visibilityPathOf = (recipeId: string): string =>
  `/api/recipes/${encodeURIComponent(recipeId)}/visibility`;

export const visibilityChange = (recipeId: string) => ({
  method: 'PUT',
  url: visibilityPathOf(recipeId),
});

export const isVisibilityChange =
  (recipeId: string) =>
  (req: HttpRequest<unknown>): boolean =>
    req.method === 'PUT' && urlOf(req).pathname === visibilityPathOf(recipeId);

export const isAnyVisibilityChange = (req: HttpRequest<unknown>): boolean =>
  req.method === 'PUT' && VISIBILITY_PATH.test(urlOf(req).pathname);

export const visibilityProblem = (status: number, code: string, title = 'Refus'): Reply =>
  refuse(status, { type: 'about:blank', title, status, code });

export const recipeNotPrivate = visibilityProblem(
  409,
  'RECIPE_NOT_PRIVATE',
  'Recette déjà partagée',
);
export const groupUnavailable = visibilityProblem(422, 'GROUP_UNAVAILABLE', 'Groupe indisponible');
export const recipeGone = refuse(404, {
  type: 'about:blank',
  title: 'Ressource introuvable',
  status: 404,
});

const COPY_PATH = /^\/api\/recipes\/[^/]+\/copies$/;

export const copyPathOf = (recipeId: string): string =>
  `/api/recipes/${encodeURIComponent(recipeId)}/copies`;

export const copyRequest = (recipeId: string) => ({ method: 'POST', url: copyPathOf(recipeId) });

export const isCopyRequest =
  (recipeId: string) =>
  (req: HttpRequest<unknown>): boolean =>
    req.method === 'POST' && urlOf(req).pathname === copyPathOf(recipeId);

export const isAnyCopyRequest = (req: HttpRequest<unknown>): boolean =>
  req.method === 'POST' && COPY_PATH.test(urlOf(req).pathname);

export const recipeNotPublic = visibilityProblem(
  409,
  'RECIPE_NOT_PUBLIC',
  'Seule une recette publique peut être copiée dans un groupe',
);
export const recipeHidden = visibilityProblem(
  409,
  'RECIPE_HIDDEN',
  'Une recette masquée ne peut pas être copiée',
);
export const photoUnavailable = visibilityProblem(
  422,
  'PHOTO_UNAVAILABLE',
  'Photo de la recette introuvable',
);
