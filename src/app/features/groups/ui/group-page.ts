import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FocusOnArrival } from '../../account/ui/focus-on-arrival';

@Component({
  selector: 'app-group-page',
  imports: [FocusOnArrival, RouterLink],
  host: { class: 'block px-4 pt-28 pb-20 sm:px-8' },
  template: `
    <section aria-labelledby="group-title" class="mx-auto max-w-4xl space-y-6">
      <h1
        id="group-title"
        appFocusOnArrival
        class="text-3xl font-black tracking-tight text-white focus:outline-none sm:text-4xl"
      >
        Groupe
      </h1>
      <a
        routerLink="/groupes"
        class="inline-block rounded-md bg-zinc-800 px-4 py-2 text-sm font-semibold text-zinc-200 hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        Mes groupes
      </a>
    </section>
  `,
})
export default class GroupPage {}
