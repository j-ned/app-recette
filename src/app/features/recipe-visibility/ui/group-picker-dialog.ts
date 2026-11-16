import { Component, computed, inject, input, output, signal } from '@angular/core';
import { FormField, FormRoot, form, required } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import { ModalDialog } from '../../../shared/ui/dialog/modal-dialog';
import { focusFirstInvalidField } from '../../auth/ui/auth-form-rules';
import { GroupsGateway } from '../../groups/domain/groups.gateway';
import { HttpGroupsGateway } from '../../groups/infra/http-groups.gateway';
import { MyGroupOptions } from '../my-group-options';

@Component({
  selector: 'app-group-picker-dialog',
  imports: [ModalDialog, FormRoot, FormField, RouterLink],
  providers: [MyGroupOptions, { provide: GroupsGateway, useClass: HttpGroupsGateway }],
  template: `
    <dialog
      appModalDialog
      aria-modal="true"
      aria-labelledby="group-picker-title"
      [attr.aria-describedby]="explanation() === null ? null : 'group-picker-explanation'"
      [initialFocus]="groupField"
      (dismissed)="dismissed.emit()"
      class="app-dialog m-auto w-[min(28rem,calc(100vw-2rem))] max-h-[calc(100dvh-2rem)] border-0 bg-transparent p-0 text-white backdrop:bg-black/80"
    >
      <form
        [formRoot]="pickerForm"
        class="space-y-4 rounded-xl border border-zinc-800 bg-zinc-900 p-6 text-sm text-zinc-300"
      >
        <h2 id="group-picker-title" class="text-lg font-bold text-white">{{ heading() }}</h2>
        @if (explanation(); as text) {
          <p id="group-picker-explanation">{{ text }}</p>
        }
        <div class="space-y-1">
          <label for="group-picker-group" class="block font-semibold text-zinc-300">Groupe</label>
          <select
            #groupField
            id="group-picker-group"
            [formField]="pickerForm.groupId"
            [attr.aria-invalid]="groupError() !== null"
            [attr.aria-describedby]="description()"
            class="w-full rounded-md border border-zinc-500 bg-zinc-900 px-3 py-2 text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <option value="">Choisir un groupe</option>
            @for (option of groups.options(); track option.id) {
              <option [value]="option.id">{{ option.name }}</option>
            }
          </select>
          @switch (groups.hint()) {
            @case ('failed') {
              <p id="group-picker-hint" class="text-zinc-400">
                Vos groupes n’ont pas pu être chargés.
              </p>
            }
            @case ('no-group') {
              <p id="group-picker-hint" class="text-zinc-400">
                <a routerLink="/groupes" class="text-white underline">
                  Rejoignez ou créez un groupe
                </a>
                pour partager une recette en privé.
              </p>
            }
          }
          @if (groupError(); as message) {
            <p id="group-picker-error" class="text-red-300">{{ message }}</p>
          }
        </div>
        <div class="flex flex-col gap-3 pt-2 sm:flex-row sm:justify-end">
          <button
            type="submit"
            class="cursor-pointer rounded-lg bg-red-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            {{ submitLabel() }}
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
export class GroupPickerDialog {
  readonly heading = input.required<string>();
  readonly submitLabel = input.required<string>();
  /** Texte qui décrit le dialogue, ou `null` quand le titre suffit. */
  readonly explanation = input.required<string | null>();
  /** Identifiant du groupe choisi. */
  readonly confirmed = output<string>();
  readonly dismissed = output();

  protected readonly groups = inject(MyGroupOptions);

  private readonly draft = signal({ groupId: '' });
  protected readonly pickerForm = form(
    this.draft,
    (path) => {
      required(path.groupId, { message: 'Choisissez un groupe.' });
    },
    { submission: { action: () => this.confirm(), onInvalid: focusFirstInvalidField } },
  );

  protected readonly groupError = computed(() => {
    const field = this.pickerForm.groupId();
    return field.touched() ? (field.errors()[0]?.message ?? null) : null;
  });
  protected readonly description = computed(() => {
    const ids = [
      this.groups.hint() === null ? null : 'group-picker-hint',
      this.groupError() === null ? null : 'group-picker-error',
    ].filter((id) => id !== null);
    return ids.length === 0 ? null : ids.join(' ');
  });

  private confirm(): Promise<void> {
    this.confirmed.emit(this.draft().groupId);
    return Promise.resolve();
  }
}
