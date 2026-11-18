import { Component, type ElementRef, input, viewChildren } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { ConversationRow } from '../domain/conversation-row';

@Component({
  selector: 'app-conversation-list',
  imports: [RouterLink],
  host: { class: 'block' },
  template: `
    <ul class="divide-y divide-white/10 rounded-xl border border-white/10 bg-zinc-900/60">
      @for (row of rows(); track row.id) {
        <li>
          <a
            #rowLink
            [routerLink]="['/messages', row.id]"
            class="flex flex-col gap-1 p-4 transition-colors hover:bg-white/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white motion-reduce:transition-none"
          >
            <span class="flex flex-wrap items-center justify-between gap-2">
              <span
                class="break-words text-white"
                [class]="row.unreadLabel === null ? 'font-medium' : 'font-bold'"
                >{{ row.correspondentName }}</span
              >
              <time
                [attr.datetime]="row.sentAt"
                [title]="row.sentAtExact"
                class="text-sm text-zinc-400"
                >{{ row.sentAgo }}</time
              >
            </span>
            <span class="flex items-center gap-3">
              <span
                class="min-w-0 flex-1 truncate text-sm"
                [class]="row.unreadLabel === null ? 'text-zinc-400' : 'font-semibold text-zinc-200'"
                >{{ row.excerpt }}</span
              >
              @if (row.unreadLabel; as unreadLabel) {
                <span
                  class="shrink-0 rounded-full bg-zinc-800 px-2.5 py-0.5 text-xs font-bold text-zinc-200"
                  >{{ unreadLabel }}</span
                >
              }
            </span>
          </a>
        </li>
      }
    </ul>
  `,
})
export class ConversationList {
  readonly rows = input.required<readonly ConversationRow[]>();

  private readonly rowLinks = viewChildren<ElementRef<HTMLAnchorElement>>('rowLink');

  focusRow(index: number): void {
    this.rowLinks()[index]?.nativeElement.focus();
  }
}
