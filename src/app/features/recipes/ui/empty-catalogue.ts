import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { SessionStore } from '../../auth/session.store';

@Component({
  selector: 'app-empty-catalogue',
  imports: [RouterLink],
  host: { class: 'block pt-28 pb-20 px-4 md:px-12' },
  template: `
    <section class="max-w-2xl mx-auto text-center space-y-4">
      <h1 class="text-2xl sm:text-4xl font-black tracking-tight text-white">
        Le catalogue attend sa première recette
      </h1>
      <p class="text-zinc-300">
        Personne n’a encore publié de recette. Partagez la vôtre pour ouvrir le catalogue.
      </p>
      @switch (session()) {
        @case ('authenticated') {
          <div class="flex flex-col sm:flex-row items-center justify-center gap-3 pt-4">
            <a routerLink="/recettes/nouvelle" [class]="primaryAction">Créer ma première recette</a>
            <a
              routerLink="/recettes/nouvelle"
              [queryParams]="{ import: 1 }"
              [class]="secondaryAction"
            >
              Importer depuis un site
            </a>
          </div>
        }
        @case ('anonymous') {
          <div class="flex flex-col sm:flex-row items-center justify-center gap-3 pt-4">
            <a routerLink="/connexion" [queryParams]="publishReturn" [class]="primaryAction">
              Se connecter pour publier
            </a>
            <a routerLink="/inscription" [queryParams]="publishReturn" [class]="secondaryAction">
              Créer un compte
            </a>
          </div>
        }
      }
    </section>
  `,
})
export class EmptyCatalogue {
  readonly session = input.required<ReturnType<SessionStore['state']>['status']>();

  protected readonly publishReturn = { returnUrl: '/recettes/nouvelle' } as const;
  protected readonly primaryAction =
    'inline-flex items-center justify-center bg-red-600 hover:bg-red-700 text-white font-bold px-5 py-2.5 rounded-lg text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';
  protected readonly secondaryAction =
    'inline-flex items-center justify-center border border-zinc-500 hover:border-white text-white font-bold px-5 py-2.5 rounded-lg text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';
}
