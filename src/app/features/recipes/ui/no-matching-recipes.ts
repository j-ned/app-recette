import { Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-no-matching-recipes',
  imports: [RouterLink],
  host: { class: 'block text-center py-20 space-y-4' },
  template: `
    <div class="text-5xl" aria-hidden="true">🍳</div>
    @if (searching()) {
      <h2 class="text-xl font-bold text-zinc-300">
        Aucune recette ne correspond à votre recherche
      </h2>
      <p class="text-sm text-zinc-400 max-w-md mx-auto">
        @if (canCreate()) {
          Essayez un autre mot-clé ou ajoutez votre propre recette avec le bouton « Créer Recette ».
        } @else {
          Essayez un autre mot-clé.
        }
      </p>
    } @else {
      <h2 class="text-xl font-bold text-zinc-300">Aucune recette ne correspond à ces filtres</h2>
      <p class="text-sm text-zinc-400 max-w-md mx-auto">
        Retirez un filtre pour élargir la sélection.
      </p>
    }
    <div class="flex flex-col sm:flex-row items-center justify-center gap-3">
      @if (canCreate()) {
        <a
          routerLink="/recettes/nouvelle"
          class="inline-flex items-center gap-2 bg-red-600 hover:bg-red-700 text-white font-bold px-5 py-2.5 rounded-lg text-sm transition-transform hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          + Enregistrer cette recette
        </a>
      }
      @if (canResetFilters()) {
        <button
          type="button"
          (click)="resetFilters.emit()"
          class="inline-flex items-center border border-zinc-500 hover:border-white text-white font-bold px-5 py-2.5 rounded-lg text-sm cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Réinitialiser les filtres
        </button>
      }
      @if (profileName(); as name) {
        <button
          type="button"
          (click)="removeProfile.emit()"
          class="inline-flex items-center border border-zinc-500 hover:border-white text-white font-bold px-5 py-2.5 rounded-lg text-sm cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Retirer le filtre du profil {{ name }}
        </button>
      }
    </div>
  `,
})
export class NoMatchingRecipes {
  /** Une recherche est tapée : sinon, seuls des filtres (critères, profil) vident la liste. */
  readonly searching = input.required<boolean>();
  /** Enregistrer une recette demande un compte : on ne le propose pas à un visiteur. */
  readonly canCreate = input.required<boolean>();
  readonly canResetFilters = input.required<boolean>();
  readonly profileName = input.required<string | null>();
  readonly resetFilters = output();
  readonly removeProfile = output();
}
