import { Component, inject } from '@angular/core';
import { RecipeDifficultySchema, type RecipeDifficulty } from '../../../core/models/recipe.model';
import { CatalogFacade } from '../catalog.facade';
import { TIME_LIMITS, type TimeLimit } from '../domain/catalog-filter';

const TIME_CHOICES: readonly { readonly label: string; readonly value: TimeLimit | null }[] = [
  { label: 'Sans limite', value: null },
  ...TIME_LIMITS.map((limit) => ({ label: `${String(limit)} min`, value: limit })),
];

@Component({
  selector: 'app-catalog-filters-panel',
  host: {
    class:
      'fixed inset-x-4 top-16 z-50 max-h-[calc(100dvh-5rem)] overflow-y-auto space-y-4 rounded-xl border border-zinc-800 bg-zinc-950 p-4 text-sm text-white shadow-2xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-3 sm:w-72 sm:max-h-none',
  },
  template: `
    <fieldset class="space-y-2">
      <legend class="mb-2 text-xs font-bold uppercase tracking-wider text-zinc-400">
        Temps total maximal
      </legend>
      @for (choice of timeChoices; track choice.label) {
        <label class="flex items-center gap-2 cursor-pointer">
          <input
            type="radio"
            name="catalog-time-limit"
            class="size-4 accent-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            [checked]="facade.criteria().maxTotalMinutes === choice.value"
            (change)="facade.updateCriteria({ maxTotalMinutes: choice.value })"
          />
          {{ choice.label }}
        </label>
      }
    </fieldset>

    <fieldset class="space-y-2">
      <legend class="mb-2 text-xs font-bold uppercase tracking-wider text-zinc-400">
        Difficulté
      </legend>
      @for (difficulty of difficulties; track difficulty) {
        <label class="flex items-center gap-2 cursor-pointer">
          <input
            #difficultyBox
            type="checkbox"
            class="size-4 accent-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            [checked]="facade.criteria().difficulties[difficulty]"
            (change)="setDifficulty(difficulty, difficultyBox.checked)"
          />
          {{ difficulty }}
        </label>
      }
    </fieldset>

    <label class="flex items-center gap-2 cursor-pointer">
      <input
        #vegetarianBox
        type="checkbox"
        class="size-4 accent-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        [checked]="facade.criteria().vegetarianOnly"
        (change)="facade.updateCriteria({ vegetarianOnly: vegetarianBox.checked })"
      />
      Végétarien uniquement
    </label>

    <button
      type="button"
      class="w-full rounded-lg border border-zinc-500 px-4 py-2 font-bold text-white hover:border-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      (click)="facade.resetCriteria()"
    >
      Réinitialiser
    </button>
  `,
})
export class CatalogFiltersPanel {
  protected readonly facade = inject(CatalogFacade);
  protected readonly timeChoices = TIME_CHOICES;
  protected readonly difficulties = RecipeDifficultySchema.options;

  protected setDifficulty(difficulty: RecipeDifficulty, checked: boolean): void {
    this.facade.updateCriteria({ difficulties: { [difficulty]: checked } });
  }
}
