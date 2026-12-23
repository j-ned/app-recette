import type { CanDeactivateFn } from '@angular/router';

export interface KeepsEntry {
  /** Faux quand la personne préfère garder sa saisie. */
  canLeave(): boolean | Promise<boolean>;
}

/** Posé sur la route : bouton, fond, Échap, lien ou retour du navigateur passent tous par lui. */
export const keepEntry: CanDeactivateFn<KeepsEntry> = (page) => page.canLeave();
