import { Hono, type Context } from 'hono';
import type { AuthService } from '../auth/auth-service.js';
import { readScopeOf } from '../moderation/read-scope.js';
import { problem } from '../problem.js';
import type { RecipeStore } from '../store.js';
import type { PhotoLibrary } from './photo-library.js';
import { parseFinalKey } from './photo-keys.js';

/** Une clé définitive n'est jamais réécrite : le navigateur la garde un an. */
const PUBLIC_PHOTO_CACHE_CONTROL = 'public, max-age=31536000, immutable';
/** Le CDN la relâche au bout d'une heure : une photo retenue cesse vite d'y être servie. */
const PUBLIC_PHOTO_CDN_CACHE_CONTROL = 'max-age=3600';
/** Sans `s-maxage`, le CDN ne garde pas le 404 : chaque redemande irait jusqu'à R2. */
const MISSING_PHOTO_CACHE_CONTROL = 'public, max-age=0, s-maxage=60';
/** La réponse dépend du lecteur : un cache partagé la resservirait à un autre. */
const PER_READER_CACHE_CONTROL = 'private, no-store';

type PhotoAccess = 'public' | 'per-reader' | 'refused';

interface PhotoRoutesDeps {
  readonly photos: PhotoLibrary | undefined;
  readonly store: RecipeStore;
  readonly auth: AuthService;
}

function photoNotFound(c: Context, cacheControl = MISSING_PHOTO_CACHE_CONTROL): Response {
  c.header('cache-control', cacheControl);
  c.header('x-content-type-options', 'nosniff');
  return problem(c, { title: 'Ressource introuvable', status: 404 });
}

export function photoRoutes({ photos, store, auth }: PhotoRoutesDeps) {
  const accessTo = async (
    recipePhotoUrl: string | null,
    headers: Headers,
  ): Promise<PhotoAccess> => {
    if (recipePhotoUrl === null) return 'public';
    const hidden = await store.hiddenWithPhoto(recipePhotoUrl);
    if (hidden.length === 0) return 'public';
    const scope = readScopeOf(await auth.getViewer(headers));
    const readable = await Promise.all(hidden.map((id) => store.getById(id, scope)));
    return readable.some((recipe) => recipe !== null) ? 'per-reader' : 'refused';
  };

  return new Hono()
    .get('/:folder/:file', async (c) => {
      const key = `${c.req.param('folder')}/${c.req.param('file')}`;
      const parts = parseFinalKey(key);
      if (!photos || !parts) return photoNotFound(c);
      const access = await accessTo(photos.recipePhotoUrlAt(key), c.req.raw.headers);
      if (access === 'refused') return photoNotFound(c, PER_READER_CACHE_CONTROL);
      const photo = await photos.photoAt(key);
      if (!photo) return photoNotFound(c);
      const caching =
        access === 'public'
          ? {
              'cache-control': PUBLIC_PHOTO_CACHE_CONTROL,
              'vercel-cdn-cache-control': PUBLIC_PHOTO_CDN_CACHE_CONTROL,
              'vercel-cache-tag': `photo-${parts.id}`,
            }
          : { 'cache-control': PER_READER_CACHE_CONTROL };
      return c.body(photo.body, 200, {
        'content-type': photo.contentType,
        'x-content-type-options': 'nosniff',
        ...caching,
      });
    })
    .all('/', (c) => photoNotFound(c))
    .all('/*', (c) => photoNotFound(c));
}
