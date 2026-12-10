import { DOCUMENT, InjectionToken, inject } from '@angular/core';
import type { NavigationError } from '@angular/router';

export const PageReload = new InjectionToken<(url: string) => void>('PageReload', {
  providedIn: 'root',
  factory: () => {
    const document = inject(DOCUMENT);
    return (url) => {
      document.location.assign(url);
    };
  },
});

const LAST_RELOAD_KEY = 'recetteflix.missing-chunk-reload-at';
const RELOAD_GUARD_MS = 30_000;
// Messages de Chrome, Firefox et Safari pour un import() dont le fichier n'existe plus.
const MISSING_CHUNK = /dynamically imported module|Importing a module script failed/i;

const isMissingChunk = (error: unknown): boolean =>
  error instanceof TypeError && MISSING_CHUNK.test(error.message);

/** Vrai si un rechargement vient d'avoir lieu ; sinon, note celui qui va suivre. */
const reloadedRecently = (storage: Storage, now: number): boolean => {
  const last = Number(storage.getItem(LAST_RELOAD_KEY) ?? Number.NaN);
  if (Number.isFinite(last) && now - last < RELOAD_GUARD_MS) return true;
  storage.setItem(LAST_RELOAD_KEY, String(now));
  return false;
};

/**
 * Après un déploiement, un onglet resté ouvert demande des chunks qui n'existent plus : seul un
 * rechargement complet récupère la nouvelle version. Un seul essai par demi-minute, pour ne pas
 * boucler si le fichier manque pour une autre raison.
 */
export const reloadOnMissingChunk = (failure: NavigationError): void => {
  if (!isMissingChunk(failure.error)) return;
  const reload = inject(PageReload);
  const storage = inject(DOCUMENT).defaultView?.sessionStorage;
  if (storage === undefined || reloadedRecently(storage, Date.now())) return;
  reload(failure.url);
};
