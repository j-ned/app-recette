import { Component, computed, input, linkedSignal, output } from '@angular/core';
import {
  type FieldState,
  FormField,
  FormRoot,
  form,
  validateStandardSchema,
} from '@angular/forms/signals';
import {
  CreateGroupSchema,
  type CreateGroupInput,
  GROUP_DESCRIPTION_MAX,
  GROUP_NAME_MAX,
  GroupDescriptionSchema,
  GroupNameSchema,
} from '../../../core/models/group.model';
import { ModalDialog } from '../../../shared/ui/dialog/modal-dialog';
import { focusFirstInvalidField } from '../../auth/ui/auth-form-rules';

const shownError = (field: FieldState<string>): string | null =>
  field.touched() ? (field.errors()[0]?.message ?? null) : null;

const describedBy = (field: string, error: string | null): string =>
  error === null ? `${field}-counter` : `${field}-counter ${field}-error`;

@Component({
  selector: 'app-group-form-dialog',
  imports: [ModalDialog, FormRoot, FormField],
  template: `
    <dialog
      appModalDialog
      aria-modal="true"
      aria-labelledby="group-form-title"
      [initialFocus]="nameField"
      (dismissed)="dismissed.emit()"
      class="app-dialog m-auto w-[min(28rem,calc(100vw-2rem))] max-h-[calc(100dvh-2rem)] border-0 bg-transparent p-0 text-white backdrop:bg-black/80"
    >
      <form
        [formRoot]="groupForm"
        class="space-y-4 rounded-xl border border-zinc-800 bg-zinc-900 p-6 text-sm text-zinc-300"
      >
        <h2 id="group-form-title" class="text-lg font-bold text-white">
          {{ editing() ? 'Modifier le groupe' : 'Créer un groupe' }}
        </h2>
        <div class="space-y-1">
          <label for="group-name" class="block font-semibold text-zinc-300">Nom</label>
          <input
            #nameField
            id="group-name"
            type="text"
            autocomplete="off"
            [formField]="groupForm.name"
            [attr.aria-invalid]="nameError() !== null"
            [attr.aria-describedby]="nameDescription()"
            class="w-full rounded-md border border-zinc-500 bg-zinc-900 px-3 py-2 text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          />
          <p id="group-name-counter" class="text-zinc-400">{{ nameLength() }}/{{ nameMax }}</p>
          @if (nameError(); as message) {
            <p id="group-name-error" class="text-red-300">{{ message }}</p>
          }
        </div>
        <div class="space-y-1">
          <label for="group-description" class="block font-semibold text-zinc-300">
            Description
          </label>
          <input
            id="group-description"
            type="text"
            autocomplete="off"
            [formField]="groupForm.description"
            [attr.aria-invalid]="descriptionError() !== null"
            [attr.aria-describedby]="descriptionDescription()"
            class="w-full rounded-md border border-zinc-500 bg-zinc-900 px-3 py-2 text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          />
          <p id="group-description-counter" class="text-zinc-400">
            {{ descriptionLength() }}/{{ descriptionMax }}
          </p>
          @if (descriptionError(); as message) {
            <p id="group-description-error" class="text-red-300">{{ message }}</p>
          }
        </div>
        <div class="flex flex-col gap-3 pt-2 sm:flex-row sm:justify-end">
          <button
            type="submit"
            class="cursor-pointer rounded-lg bg-red-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            {{ editing() ? 'Enregistrer' : 'Créer le groupe' }}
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
export class GroupFormDialog {
  readonly group = input<CreateGroupInput | null>(null);
  readonly confirmed = output<CreateGroupInput>();
  readonly dismissed = output();

  protected readonly nameMax = GROUP_NAME_MAX;
  protected readonly descriptionMax = GROUP_DESCRIPTION_MAX;

  protected readonly editing = computed(() => this.group() !== null);

  private readonly draft = linkedSignal(() => {
    const group = this.group();
    return { name: group?.name ?? '', description: group?.description ?? '' };
  });
  protected readonly groupForm = form(
    this.draft,
    (path) => {
      validateStandardSchema(path.name, GroupNameSchema);
      validateStandardSchema(path.description, GroupDescriptionSchema);
    },
    { submission: { action: () => this.confirm(), onInvalid: focusFirstInvalidField } },
  );

  protected readonly nameLength = computed(() => this.draft().name.length);
  protected readonly descriptionLength = computed(() => this.draft().description.length);
  protected readonly nameError = computed(() => shownError(this.groupForm.name()));
  protected readonly descriptionError = computed(() => shownError(this.groupForm.description()));
  protected readonly nameDescription = computed(() => describedBy('group-name', this.nameError()));
  protected readonly descriptionDescription = computed(() =>
    describedBy('group-description', this.descriptionError()),
  );

  private confirm(): Promise<void> {
    this.confirmed.emit(CreateGroupSchema.parse(this.draft()));
    return Promise.resolve();
  }
}
