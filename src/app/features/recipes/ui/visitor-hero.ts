import { Component, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PRIMARY_ACTION_CLASS, SECONDARY_ACTION_CLASS } from './action-classes';

@Component({
  selector: 'app-visitor-hero',
  imports: [RouterLink],
  host: {
    class:
      'relative flex flex-col justify-end min-h-[clamp(500px,70vh,850px)] sm:min-h-[clamp(500px,80vh,850px)] overflow-hidden bg-zinc-950',
  },
  template: `
    <div aria-hidden="true" class="absolute inset-0 bg-linear-to-b from-red-950/60 to-zinc-950">
      <img
        src="logo-cocotte.svg"
        alt=""
        class="hidden lg:block absolute right-12 top-1/2 -translate-y-1/2 w-80 opacity-10"
      />
    </div>
    <section
      aria-labelledby="visitor-hero-title"
      class="relative max-w-7xl w-full mx-auto px-4 md:px-12 pt-24 pb-20 sm:pb-32 md:pb-40"
    >
      <div class="max-w-2xl space-y-5">
        <h1
          id="visitor-hero-title"
          class="text-3xl sm:text-5xl font-black text-white leading-tight tracking-tight text-balance"
        >
          Les recettes de votre famille méritent mieux qu’un carnet qui jaunit.
        </h1>
        <p class="text-base sm:text-lg text-zinc-300 leading-relaxed">
          Importez une recette depuis un lien, partagez-la avec vos proches dans un groupe privé, et
          ne demandez plus jamais «&nbsp;tu mettais combien de beurre déjà&nbsp;?&nbsp;».
        </p>
        <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
          <a routerLink="/inscription" [queryParams]="signUpReturn" [class]="primaryAction">
            Créer mon carnet de famille — c’est gratuit
          </a>
          <a href="#catalogue" (click)="exploreCatalogue($event)" [class]="secondaryAction">
            Explorer les recettes
          </a>
        </div>
        <ul class="space-y-1.5 pt-2 text-sm text-zinc-400">
          @for (reason of reasons; track reason) {
            <li>{{ reason }}</li>
          }
        </ul>
      </div>
    </section>
  `,
})
export class VisitorHero {
  readonly explore = output();

  protected readonly signUpReturn = { returnUrl: '/groupes' } as const;
  protected readonly primaryAction = PRIMARY_ACTION_CLASS;
  protected readonly secondaryAction = SECONDARY_ACTION_CLASS;
  protected readonly reasons = [
    'Importez en un clic une recette trouvée sur un site.',
    'Invitez votre famille par un simple lien, dans un groupe privé.',
    'Vos recettes restent les vôtres : compte supprimable à tout moment.',
  ] as const;

  protected exploreCatalogue(event: MouseEvent): void {
    // Un clic avec modificateur appartient au navigateur (nouvel onglet, fenêtre, téléchargement).
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    this.explore.emit();
  }
}
