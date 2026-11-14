import { Component, output } from '@angular/core';

@Component({
  selector: 'app-group-actions',
  host: { class: 'flex flex-wrap gap-3' },
  template: `
    <button
      type="button"
      (click)="leaveRequested.emit()"
      class="cursor-pointer rounded-md bg-zinc-800 px-4 py-2 text-sm font-semibold text-zinc-200 hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
    >
      Quitter le groupe
    </button>
  `,
})
export class GroupActions {
  readonly leaveRequested = output();
}
