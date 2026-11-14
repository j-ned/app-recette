import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { GroupCard } from '../domain/group-card';

@Component({
  selector: 'app-group-list',
  imports: [RouterLink],
  host: { class: 'block' },
  template: `
    <ul class="grid gap-3 sm:grid-cols-2">
      @for (card of cards(); track card.id) {
        <li>
          <a
            [routerLink]="card.link"
            class="flex h-full flex-col gap-2 rounded-xl border border-white/10 bg-zinc-900/60 p-4 transition-colors hover:border-zinc-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white motion-reduce:transition-none"
          >
            <span class="text-base font-semibold break-words text-white">{{ card.name }}</span>
            <span class="flex flex-wrap items-center gap-2 text-sm text-zinc-400">
              <span>{{ card.membersLabel }}</span>
              <span
                class="rounded-full bg-zinc-800 px-2.5 py-0.5 text-xs font-semibold text-zinc-200"
              >
                {{ card.roleLabel }}
              </span>
            </span>
          </a>
        </li>
      }
    </ul>
  `,
})
export class GroupList {
  readonly cards = input.required<readonly GroupCard[]>();
}
