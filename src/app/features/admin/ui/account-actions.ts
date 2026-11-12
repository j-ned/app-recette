import { Component, computed, input, output } from '@angular/core';
import type { AccountRow } from '../domain/account-row';

@Component({
  selector: 'app-account-actions',
  host: { class: 'flex flex-wrap gap-2' },
  template: `
    @if (row().manageable) {
      <button
        type="button"
        [attr.aria-describedby]="rowHeaderId()"
        (click)="row().banned ? unbanRequested.emit() : banRequested.emit()"
        [class]="actionClass"
      >
        {{ row().banned ? 'Débannir' : 'Bannir' }}
      </button>
      @if (row().activeSessions > 0) {
        <button
          type="button"
          [attr.aria-describedby]="rowHeaderId()"
          (click)="revokeSessionsRequested.emit()"
          [class]="actionClass"
        >
          Révoquer les sessions
        </button>
      }
      @if (row().twoFactorEnabled) {
        <button
          type="button"
          [attr.aria-describedby]="rowHeaderId()"
          (click)="removeTwoFactorRequested.emit()"
          [class]="actionClass"
        >
          Retirer la 2FA
        </button>
      }
      <button
        type="button"
        [attr.aria-describedby]="rowHeaderId()"
        (click)="deleteRequested.emit()"
        [class]="actionClass"
      >
        Supprimer
      </button>
    } @else {
      <span aria-hidden="true">—</span>
      <span class="sr-only">Aucune action possible</span>
    }
  `,
})
export class AccountActions {
  protected readonly actionClass =
    'cursor-pointer rounded-md bg-zinc-800 px-4 py-2 text-sm font-semibold text-zinc-200 hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';
  readonly row = input.required<AccountRow>();
  protected readonly rowHeaderId = computed(() => `account-${this.row().id}`);
  readonly banRequested = output();
  readonly unbanRequested = output();
  readonly revokeSessionsRequested = output();
  readonly removeTwoFactorRequested = output();
  readonly deleteRequested = output();
}
