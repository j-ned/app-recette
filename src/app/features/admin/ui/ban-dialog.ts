import { Component, computed, input, output, signal } from '@angular/core';
import { FormField, FormRoot, form, validateStandardSchema } from '@angular/forms/signals';
import {
  BanAccountSchema,
  type BanAccountInput,
  BanReasonSchema,
} from '../../../core/models/admin-account.model';
import { ModalDialog } from '../../../shared/ui/dialog/modal-dialog';
import { focusFirstInvalidField } from '../../auth/ui/auth-form-rules';
import { BAN_DURATIONS, type BanDurationChoice, banDurationDays } from '../domain/ban-duration';

const REASON_MAX_LENGTH = 200;

@Component({
  selector: 'app-ban-dialog',
  imports: [ModalDialog, FormRoot, FormField],
  template: `
    <dialog
      appModalDialog
      aria-modal="true"
      aria-labelledby="ban-dialog-title"
      aria-describedby="ban-dialog-consequences"
      [initialFocus]="reasonField"
      (dismissed)="dismissed.emit()"
      class="app-dialog m-auto w-[min(28rem,calc(100vw-2rem))] max-h-[calc(100dvh-2rem)] border-0 bg-transparent p-0 text-white backdrop:bg-black/80"
    >
      <form
        [formRoot]="banForm"
        class="space-y-4 rounded-xl border border-zinc-800 bg-zinc-900 p-6 text-sm text-zinc-300"
      >
        <h2 id="ban-dialog-title" class="text-lg font-bold text-white">
          Bannir {{ accountName() }} ?
        </h2>
        <p id="ban-dialog-consequences">
          Ses sessions seront révoquées et la connexion lui sera refusée. Ses recettes et
          commentaires restent visibles.
        </p>
        <div class="space-y-1">
          <label for="ban-reason" class="block font-semibold text-zinc-300">Motif</label>
          <textarea
            #reasonField
            id="ban-reason"
            rows="3"
            [formField]="banForm.reason"
            [attr.aria-invalid]="reasonError() !== null"
            [attr.aria-describedby]="reasonDescription()"
            class="w-full rounded-md border border-zinc-500 bg-zinc-900 px-3 py-2 text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          ></textarea>
          <p id="ban-reason-counter" class="text-zinc-400">
            {{ reasonLength() }}/{{ reasonMaxLength }}
          </p>
          @if (reasonError(); as message) {
            <p id="ban-reason-error" class="text-red-300">{{ message }}</p>
          }
        </div>
        <fieldset class="flex flex-wrap gap-x-4 gap-y-2">
          <legend class="mb-1 font-semibold">Durée</legend>
          @for (duration of durations; track duration.choice) {
            <label class="flex items-center gap-2">
              <input
                type="radio"
                [value]="duration.choice"
                [formField]="banForm.duration"
                class="accent-red-600"
              />
              {{ duration.label }}
            </label>
          }
        </fieldset>
        <div class="flex flex-col gap-3 pt-2 sm:flex-row sm:justify-end">
          <button
            type="submit"
            class="cursor-pointer rounded-lg bg-red-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Bannir le compte
          </button>
          <button
            type="button"
            (click)="dismissed.emit()"
            class="cursor-pointer rounded-lg bg-zinc-800 px-5 py-2.5 text-sm font-semibold text-white hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Annuler
          </button>
        </div>
      </form>
    </dialog>
  `,
})
export class BanDialog {
  readonly accountName = input.required<string>();
  readonly confirmed = output<BanAccountInput>();
  readonly dismissed = output();

  protected readonly durations = BAN_DURATIONS;
  protected readonly reasonMaxLength = REASON_MAX_LENGTH;

  private readonly draft = signal<{ reason: string; duration: BanDurationChoice }>({
    reason: '',
    duration: '7',
  });
  protected readonly banForm = form(
    this.draft,
    (path) => {
      validateStandardSchema(path.reason, BanReasonSchema);
    },
    { submission: { action: () => this.confirm(), onInvalid: focusFirstInvalidField } },
  );

  protected readonly reasonLength = computed(() => this.draft().reason.length);
  protected readonly reasonError = computed(() => {
    const reason = this.banForm.reason();
    return reason.touched() ? (reason.errors()[0]?.message ?? null) : null;
  });
  protected readonly reasonDescription = computed(() =>
    this.reasonError() === null ? 'ban-reason-counter' : 'ban-reason-counter ban-reason-error',
  );

  private confirm(): Promise<void> {
    const { reason, duration } = this.draft();
    this.confirmed.emit(
      BanAccountSchema.parse({ reason, durationDays: banDurationDays(duration) }),
    );
    return Promise.resolve();
  }
}
