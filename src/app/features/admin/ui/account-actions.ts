import { Component, input, output } from '@angular/core';
import type { AccountRow } from '../domain/account-row';

@Component({
  selector: 'app-account-actions',
  host: { class: 'flex flex-wrap gap-2' },
  template: `
    @if (row().manageable) {
      <button
        type="button"
        [attr.aria-describedby]="'account-' + row().id"
        (click)="row().banned ? unbanRequested.emit() : banRequested.emit()"
        class="cursor-pointer rounded-md bg-zinc-800 px-4 py-2 text-sm font-semibold text-zinc-200 hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        {{ row().banned ? 'Débannir' : 'Bannir' }}
      </button>
      @if (row().activeSessions > 0) {
        <button
          type="button"
          [attr.aria-describedby]="'account-' + row().id"
          (click)="revokeSessionsRequested.emit()"
          class="cursor-pointer rounded-md bg-zinc-800 px-4 py-2 text-sm font-semibold text-zinc-200 hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Révoquer les sessions
        </button>
      }
      @if (row().twoFactorEnabled) {
        <button
          type="button"
          [attr.aria-describedby]="'account-' + row().id"
          (click)="removeTwoFactorRequested.emit()"
          class="cursor-pointer rounded-md bg-zinc-800 px-4 py-2 text-sm font-semibold text-zinc-200 hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Retirer la 2FA
        </button>
      }
    } @else {
      <span aria-hidden="true">—</span>
      <span class="sr-only">Aucune action possible</span>
    }
  `,
})
export class AccountActions {
  readonly row = input.required<AccountRow>();
  readonly banRequested = output();
  readonly unbanRequested = output();
  readonly revokeSessionsRequested = output();
  readonly removeTwoFactorRequested = output();
}
