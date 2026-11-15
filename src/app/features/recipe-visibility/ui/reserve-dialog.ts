import { Component, computed, inject, output, signal } from '@angular/core';
import { FormField, FormRoot, form, required } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import { ModalDialog } from '../../../shared/ui/dialog/modal-dialog';
import { focusFirstInvalidField } from '../../auth/ui/auth-form-rules';
import { GroupsGateway } from '../../groups/domain/groups.gateway';
import { HttpGroupsGateway } from '../../groups/infra/http-groups.gateway';
import { MyGroupOptions } from '../my-group-options';

@Component({
  selector: 'app-reserve-dialog',
  imports: [ModalDialog, FormRoot, FormField, RouterLink],
  providers: [MyGroupOptions, { provide: GroupsGateway, useClass: HttpGroupsGateway }],
  template: `
    <dialog
      appModalDialog
      aria-modal="true"
      aria-labelledby="reserve-dialog-title"
      [initialFocus]="groupField"
      (dismissed)="dismissed.emit()"
      class="app-dialog m-auto w-[min(28rem,calc(100vw-2rem))] max-h-[calc(100dvh-2rem)] border-0 bg-transparent p-0 text-white backdrop:bg-black/80"
    >
      <form
        [formRoot]="reserveForm"
        class="space-y-4 rounded-xl border border-zinc-800 bg-zinc-900 p-6 text-sm text-zinc-300"
      >
        <h2 id="reserve-dialog-title" class="text-lg font-bold text-white">Réserver à un groupe</h2>
        <div class="space-y-1">
          <label for="reserve-group" class="block font-semibold text-zinc-300">Groupe</label>
          <select
            #groupField
            id="reserve-group"
            [formField]="reserveForm.groupId"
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
              <p id="reserve-group-hint" class="text-zinc-400">
                Vos groupes n’ont pas pu être chargés.
              </p>
            }
            @case ('no-group') {
              <p id="reserve-group-hint" class="text-zinc-400">
                <a routerLink="/groupes" class="text-white underline">
                  Rejoignez ou créez un groupe
                </a>
                pour partager une recette en privé.
              </p>
            }
          }
          @if (groupError(); as message) {
            <p id="reserve-group-error" class="text-red-300">{{ message }}</p>
          }
        </div>
        <div class="flex flex-col gap-3 pt-2 sm:flex-row sm:justify-end">
          <button
            type="submit"
            class="cursor-pointer rounded-lg bg-red-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Réserver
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
export class ReserveDialog {
  /** Identifiant du groupe choisi. */
  readonly confirmed = output<string>();
  readonly dismissed = output();

  protected readonly groups = inject(MyGroupOptions);

  private readonly draft = signal({ groupId: '' });
  protected readonly reserveForm = form(
    this.draft,
    (path) => {
      required(path.groupId, { message: 'Choisissez un groupe.' });
    },
    { submission: { action: () => this.confirm(), onInvalid: focusFirstInvalidField } },
  );

  protected readonly groupError = computed(() => {
    const field = this.reserveForm.groupId();
    return field.touched() ? (field.errors()[0]?.message ?? null) : null;
  });
  protected readonly description = computed(() => {
    const ids = [
      this.groups.hint() === null ? null : 'reserve-group-hint',
      this.groupError() === null ? null : 'reserve-group-error',
    ].filter((id) => id !== null);
    return ids.length === 0 ? null : ids.join(' ');
  });

  private confirm(): Promise<void> {
    this.confirmed.emit(this.draft().groupId);
    return Promise.resolve();
  }
}
