import { Component, inject } from '@angular/core';
import { ConfirmationFacade } from '../../../core/dialogs/confirmation.facade';
import { ModalDialog } from './modal-dialog';

@Component({
  selector: 'app-confirm-dialog',
  imports: [ModalDialog],
  template: `
    @if (confirmations.request(); as request) {
      <dialog
        appModalDialog
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-message"
        [initialFocus]="cancel"
        (dismissed)="confirmations.answer(false)"
        class="app-dialog m-auto w-[min(28rem,calc(100vw-2rem))] max-h-[calc(100dvh-2rem)] border-0 bg-transparent p-0 text-white backdrop:bg-black/80"
      >
        <div class="rounded-xl border border-zinc-800 bg-zinc-900 p-6">
          <h2 id="confirm-dialog-title" class="text-lg font-bold text-white">
            {{ request.title }}
          </h2>
          <p id="confirm-dialog-message" class="mt-2 text-sm text-zinc-300">
            {{ request.message }}
          </p>
          <div class="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <button
              #cancel
              type="button"
              (click)="confirmations.answer(false)"
              class="cursor-pointer rounded-lg bg-zinc-800 px-5 py-2.5 text-sm font-semibold text-white hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              Annuler
            </button>
            <button
              type="button"
              (click)="confirmations.answer(true)"
              class="cursor-pointer rounded-lg bg-red-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              {{ request.confirmLabel }}
            </button>
          </div>
        </div>
      </dialog>
    }
  `,
})
export class ConfirmDialog {
  protected readonly confirmations = inject(ConfirmationFacade);
}
