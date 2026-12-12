import { Component, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { FocusOnArrival } from '../../account/ui/focus-on-arrival';
import { SessionStore } from '../../auth/session.store';

const BUTTON_CLASS =
  'inline-block cursor-pointer rounded-lg px-5 py-2.5 text-sm font-bold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

/**
 * Arrivée sur une recette que le serveur ne rend pas. Il répond 404 aussi pour une recette de
 * groupe invisible : un visiteur peut se connecter pour réessayer, puis revenir à la recette.
 */
@Component({
  selector: 'app-unreached-recipe-page',
  imports: [FocusOnArrival, RouterLink],
  host: { class: 'block px-4 pt-28 pb-20 sm:px-8' },
  template: `
    <section aria-labelledby="introuvable-titre" class="mx-auto max-w-2xl space-y-6">
      <h1
        id="introuvable-titre"
        appFocusOnArrival
        class="text-3xl font-black tracking-tight text-white focus:outline-none sm:text-4xl"
      >
        Recette introuvable
      </h1>
      @if (session.isAuthenticated()) {
        <p class="text-zinc-300">
          Cette recette n’existe pas, a été supprimée, ou n’est pas partagée avec vous.
        </p>
      } @else {
        <p class="text-zinc-300">
          Cette recette n’existe pas, ou n’est visible que par les membres de son groupe. Si on vous
          l’a partagée, connectez-vous pour la voir.
        </p>
      }
      <div class="flex flex-wrap gap-3">
        @if (!session.isAuthenticated()) {
          <a [routerLink]="signInLink()" [class]="primaryClass">Se connecter</a>
        }
        <a routerLink="/" [class]="secondaryClass">Voir toutes les recettes</a>
      </div>
    </section>
  `,
})
export default class UnreachedRecipePage {
  /** Lu dans l'adresse (`?recette=`) : l'id de la recette demandée. */
  readonly recette = input<string>();

  protected readonly session = inject(SessionStore);
  private readonly router = inject(Router);

  protected readonly primaryClass = `${BUTTON_CLASS} bg-red-600 text-white hover:bg-red-700`;
  protected readonly secondaryClass = `${BUTTON_CLASS} bg-zinc-800 text-zinc-200 hover:bg-zinc-700`;

  // L'id passe par un segment d'URL encodé : il ne peut pas sortir de /recettes/.
  protected readonly signInLink = computed(() => {
    const id = this.recette();
    if (id === undefined || id === '') return this.router.createUrlTree(['/connexion']);
    const recipe = this.router.serializeUrl(this.router.createUrlTree(['/recettes', id]));
    return this.router.createUrlTree(['/connexion'], { queryParams: { returnUrl: recipe } });
  });
}
