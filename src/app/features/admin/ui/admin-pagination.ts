import { Component, input, output } from '@angular/core';

@Component({
  selector: 'app-admin-pagination',
  host: {
    role: 'navigation',
    '[attr.aria-label]': 'label()',
    class: 'flex flex-wrap items-center justify-between gap-3',
  },
  template: `
    <button
      type="button"
      [disabled]="page() <= 1"
      (click)="pageRequested.emit(page() - 1)"
      class="cursor-pointer rounded-md bg-zinc-800 px-4 py-2 text-sm font-semibold text-zinc-200 hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-60"
    >
      Page précédente
    </button>
    <p class="text-sm text-zinc-400">Page {{ page() }} sur {{ pageCount() }}</p>
    <button
      type="button"
      [disabled]="page() >= pageCount()"
      (click)="pageRequested.emit(page() + 1)"
      class="cursor-pointer rounded-md bg-zinc-800 px-4 py-2 text-sm font-semibold text-zinc-200 hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-60"
    >
      Page suivante
    </button>
  `,
})
export class AdminPagination {
  readonly label = input.required<string>();
  readonly page = input.required<number>();
  readonly pageCount = input.required<number>();
  readonly pageRequested = output<number>();
}
