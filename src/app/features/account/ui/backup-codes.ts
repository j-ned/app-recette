import { Component, input, output } from '@angular/core';
import { FocusOnArrival } from './focus-on-arrival';

@Component({
  selector: 'app-backup-codes',
  imports: [FocusOnArrival],
  host: { class: 'block space-y-4' },
  template: `
    <h4 appFocusOnArrival class="font-bold text-white focus:outline-none">Vos codes de secours</h4>
    <p class="text-sm text-zinc-300">
      Chaque code ouvre une seule connexion si vous n’avez plus votre application. Notez-les en lieu
      sûr : ils ne seront plus affichés.
    </p>
    <ul class="grid grid-cols-2 gap-2 rounded-md border border-zinc-800 p-3 font-mono text-white">
      @for (code of codes(); track code) {
        <li>{{ code }}</li>
      }
    </ul>
    <button
      type="button"
      (click)="acknowledged.emit()"
      class="rounded-md bg-red-600 px-4 py-2.5 font-bold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
    >
      J’ai noté mes codes
    </button>
  `,
})
export class BackupCodes {
  readonly codes = input.required<readonly string[]>();
  readonly acknowledged = output();
}
