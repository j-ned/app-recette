import { Component, input, output } from '@angular/core';
import type { HiddenContentRow } from '../domain/hidden-content-row';

@Component({
  selector: 'app-hidden-content-table',
  host: {
    role: 'region',
    'aria-labelledby': 'hidden-content-caption',
    tabindex: '0',
    '[attr.aria-busy]': 'busy() || null',
    class:
      'relative block overflow-x-auto rounded-lg border border-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white',
  },
  template: `
    <table class="w-full min-w-[52rem] border-collapse text-left text-sm text-zinc-300">
      <caption id="hidden-content-caption" class="px-4 py-3 text-left text-sm text-zinc-400">
        Contenus masqués, page
        {{
          page()
        }}
        sur
        {{
          pageCount()
        }}
      </caption>
      <thead
        class="border-b border-white/10 text-xs font-semibold tracking-wide text-zinc-400 uppercase"
      >
        <tr>
          <th scope="col" class="px-4 py-3">Type</th>
          <th scope="col" class="px-4 py-3">Contenu</th>
          <th scope="col" class="px-4 py-3">Auteur</th>
          <th scope="col" class="px-4 py-3">Masqué le</th>
          <th scope="col" class="px-4 py-3">Actions</th>
        </tr>
      </thead>
      <tbody>
        @for (row of rows(); track row.kind + row.id) {
          @let labelId = 'hidden-' + row.kind + '-' + row.id;
          <tr
            [attr.aria-busy]="row.id === busyId() || null"
            class="border-b border-white/5 align-top last:border-b-0"
          >
            <td class="px-4 py-3 whitespace-nowrap">{{ row.kindLabel }}</td>
            <th
              scope="row"
              [id]="labelId"
              class="min-w-56 px-4 py-3 font-semibold break-words text-white"
            >
              {{ row.label }}
            </th>
            <td class="px-4 py-3">{{ row.authorLabel }}</td>
            <td class="px-4 py-3 whitespace-nowrap text-zinc-400">{{ row.hiddenOn }}</td>
            <td class="px-4 py-3">
              <span class="flex gap-2">
                <button
                  type="button"
                  (click)="openRequested.emit(row)"
                  [attr.aria-describedby]="labelId"
                  [class]="actionClass"
                >
                  Voir
                </button>
                <button
                  type="button"
                  (click)="restoreRequested.emit(row)"
                  [attr.aria-describedby]="labelId"
                  [class]="actionClass"
                >
                  Rétablir
                </button>
              </span>
            </td>
          </tr>
        }
      </tbody>
    </table>
  `,
})
export class HiddenContentTable {
  readonly rows = input.required<readonly HiddenContentRow[]>();
  readonly page = input.required<number>();
  readonly pageCount = input.required<number>();
  readonly busy = input(false);
  readonly busyId = input<string | null>(null);
  readonly openRequested = output<HiddenContentRow>();
  readonly restoreRequested = output<HiddenContentRow>();

  protected readonly actionClass =
    'cursor-pointer rounded-md bg-zinc-800 px-3 py-1.5 text-sm font-semibold text-zinc-200 hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';
}
