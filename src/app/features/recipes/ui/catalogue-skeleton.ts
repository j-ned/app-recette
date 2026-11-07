import { Component } from '@angular/core';

@Component({
  selector: 'app-catalogue-skeleton',
  host: { 'aria-busy': 'true', class: 'block pb-20' },
  template: `
    <p role="status" class="sr-only">Chargement des recettes…</p>
    <div aria-hidden="true">
      <div
        class="h-[70vh] sm:h-[80vh] min-h-[500px] max-h-[850px] bg-zinc-900 flex flex-col justify-end px-4 md:px-12 pb-20 sm:pb-32 md:pb-40 gap-4"
      >
        <div
          class="h-10 sm:h-14 w-3/4 max-w-xl rounded-md bg-zinc-800 animate-pulse motion-reduce:animate-none"
        ></div>
        <div
          class="h-4 w-2/3 max-w-lg rounded bg-zinc-800 animate-pulse motion-reduce:animate-none"
        ></div>
        <div class="flex gap-3">
          <div
            class="h-10 w-28 rounded-md bg-zinc-800 animate-pulse motion-reduce:animate-none"
          ></div>
          <div
            class="h-10 w-28 rounded-md bg-zinc-800 animate-pulse motion-reduce:animate-none"
          ></div>
        </div>
      </div>

      <div class="relative z-20 -mt-8 sm:-mt-16 md:-mt-24 space-y-6 sm:space-y-8">
        @for (row of rows; track row) {
          <div class="space-y-3 px-4 md:px-12 overflow-hidden">
            <div
              class="h-5 w-48 rounded bg-zinc-800 animate-pulse motion-reduce:animate-none"
            ></div>
            <div class="flex gap-3 md:gap-4">
              @for (card of cards; track card) {
                <div
                  class="shrink-0 w-40 sm:w-56 md:w-64 aspect-16/10 rounded-md bg-zinc-800 animate-pulse motion-reduce:animate-none"
                ></div>
              }
            </div>
          </div>
        }
      </div>
    </div>
  `,
})
export class CatalogueSkeleton {
  protected readonly rows = [1, 2, 3] as const;
  protected readonly cards = [1, 2, 3, 4, 5, 6] as const;
}
