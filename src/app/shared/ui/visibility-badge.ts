import { Component, input } from '@angular/core';
import { Icon } from './icon/icon';
import type { VisibilityLabel } from './visibility-label';

@Component({
  selector: 'app-visibility-badge',
  imports: [Icon],
  host: {
    class:
      'flex w-fit max-w-full items-center gap-1 rounded bg-zinc-800 px-2 py-0.5 text-[10px] font-bold text-zinc-200',
    '[attr.title]': 'label().text',
  },
  template: `
    @if (label().icon; as icon) {
      <app-icon [name]="icon" class="size-3" />
    }
    <span class="min-w-0 truncate">{{ label().text }}</span>
  `,
})
export class VisibilityBadge {
  readonly label = input.required<VisibilityLabel>();
}
