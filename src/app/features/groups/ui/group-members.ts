import { Component, type ElementRef, input, output, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { MemberRow } from '../domain/group-view';
import { SECONDARY_BUTTON_CLASS } from './secondary-button';

@Component({
  selector: 'app-group-members',
  imports: [RouterLink],
  host: { class: 'block space-y-3' },
  template: `
    <h2
      #title
      tabindex="-1"
      class="text-xl font-bold text-white focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
    >
      {{ heading() }}
    </h2>
    <ul class="divide-y divide-white/10 rounded-xl border border-white/10 bg-zinc-900/60">
      @for (row of members(); track row.id) {
        <li class="flex flex-wrap items-center justify-between gap-3 p-4">
          <div class="flex min-w-0 flex-col gap-1">
            <p class="break-words text-white">
              <span [id]="'group-member-' + row.id" class="font-semibold">{{ row.name }}</span>
              @if (row.isViewer) {
                <span class="text-zinc-300"> (vous)</span>
              }
            </p>
            <p class="flex flex-wrap items-center gap-2 text-sm text-zinc-400">
              <span
                class="rounded-full bg-zinc-800 px-2.5 py-0.5 text-xs font-semibold text-zinc-200"
              >
                {{ row.roleLabel }}
              </span>
              <span>{{ row.joinedLabel }}</span>
            </p>
          </div>
          <div class="flex flex-wrap gap-2">
            @if (row.canWrite) {
              <a
                [routerLink]="['/messages/ecrire', row.id]"
                [class]="removeClass"
                class="inline-block"
              >
                Écrire <span class="sr-only">à {{ row.name }}</span>
              </a>
            }
            @if (row.removable) {
              <button
                type="button"
                [attr.aria-describedby]="'group-member-' + row.id"
                (click)="removeRequested.emit(row)"
                [class]="removeClass"
              >
                Retirer
              </button>
            }
          </div>
        </li>
      }
    </ul>
  `,
})
export class GroupMembers {
  readonly heading = input.required<string>();
  readonly members = input.required<readonly MemberRow[]>();
  readonly removeRequested = output<MemberRow>();

  protected readonly removeClass = SECONDARY_BUTTON_CLASS;

  private readonly titleRef = viewChild.required<ElementRef<HTMLElement>>('title');

  focusHeading(): void {
    this.titleRef().nativeElement.focus();
  }
}
