import { Component, output } from '@angular/core';

@Component({
  selector: 'app-empty-favorites',
  host: { class: 'block text-center py-20 space-y-4' },
  template: `
    <div class="text-5xl" aria-hidden="true">🤍</div>
    <h2 class="text-xl font-bold text-zinc-300">Votre liste est vide</h2>
    <p class="text-sm text-zinc-400 max-w-md mx-auto">
      Ajoutez une recette avec le bouton « Ma liste » d’une carte ou de sa fiche : elle vous
      attendra ici.
    </p>
    <button
      type="button"
      (click)="browse.emit()"
      class="inline-flex items-center gap-2 bg-red-600 hover:bg-red-700 text-white font-bold px-5 py-2.5 rounded-lg text-sm cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
    >
      Parcourir les recettes
    </button>
  `,
})
export class EmptyFavorites {
  readonly browse = output();
}
