import { copyText } from './clipboard';

export interface SharedLink {
  readonly title: string;
  readonly url: string;
}

/** `shared` et `cancelled` : la feuille de partage du système a parlé, il n'y a rien à ajouter. */
export type ShareOutcome = 'shared' | 'cancelled' | 'copied' | 'failed';

/**
 * Partage natif d'abord (surtout mobile), sinon copie de l'adresse. Un partage refusé autrement
 * que par la personne (permission, données) se rabat sur la copie.
 */
/** `navigator.share` manque sur la plupart des navigateurs de bureau malgré le typage du DOM. */
export const canShareNatively = (): boolean => typeof navigator.share === 'function';

export async function shareLink(link: SharedLink): Promise<ShareOutcome> {
  if (canShareNatively()) {
    try {
      await navigator.share({ title: link.title, url: link.url });
      return 'shared';
    } catch (cause: unknown) {
      if (cause instanceof DOMException && cause.name === 'AbortError') return 'cancelled';
    }
  }
  return (await copyText(link.url)) ? 'copied' : 'failed';
}
