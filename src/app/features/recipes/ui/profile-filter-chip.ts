import { Component, computed, input, output } from '@angular/core';
import { Icon } from '../../../shared/ui/icon/icon';

@Component({
  selector: 'app-profile-filter-chip',
  imports: [Icon],
  host: {
    class:
      'inline-flex items-center gap-1 rounded-full bg-zinc-800 py-1 pl-3 pr-1 text-sm font-semibold text-white',
  },
  template: `
    <span>Profil : {{ name() }}</span>
    <button
      type="button"
      [attr.aria-label]="removeLabel()"
      class="grid size-6 place-items-center rounded-full text-zinc-300 hover:text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      (click)="remove.emit()"
    >
      <app-icon class="size-4" name="x" />
    </button>
  `,
})
export class ProfileFilterChip {
  readonly name = input.required<string>();
  readonly remove = output();

  protected readonly removeLabel = computed(() => `Retirer le filtre du profil ${this.name()}`);
}
