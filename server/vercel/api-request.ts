const API_ROOT = '/api';

/** Paramètre de requête posé par chaque réécriture Vercel → racine du chemin d'origine. */
const ROOT_OF_PARAM = { __path: API_ROOT, __photo: '/photos' } as const;

const isSafeRelativePath = (path: string): boolean =>
  path.length > 0 &&
  !path.startsWith('/') &&
  path.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..');

/**
 * Les réécritures Vercel transmettent le chemin demandé en query (`/api?__path=…`,
 * `/api?__photo=…`) : on reconstruit l'URL d'origine pour que les routes Hono correspondent.
 */
export function restoreApiPath(request: Request): Request {
  const url = new URL(request.url);
  if (url.pathname !== API_ROOT) return request;
  const rewrites = Object.entries(ROOT_OF_PARAM).flatMap(([param, root]) => {
    const rewritten = url.searchParams.get(param);
    return rewritten === null ? [] : [{ param, root, rewritten }];
  });
  const [rewrite, ...others] = rewrites;
  if (rewrite === undefined) return request;
  for (const { param } of rewrites) url.searchParams.delete(param);
  // Aucune règle Vercel ne pose les deux paramètres : on n'en privilégie aucun.
  if (others.length > 0) return new Request(url, request);
  const { root, rewritten } = rewrite;
  url.pathname = isSafeRelativePath(rewritten) ? `${root}/${rewritten}` : API_ROOT;
  // La normalisation WHATWG décode `%2e%2e` en `..` : on vérifie le chemin final, pas l'entrée.
  if (url.pathname !== API_ROOT && !url.pathname.startsWith(`${root}/`)) {
    url.pathname = API_ROOT;
  }
  return new Request(url, request);
}
