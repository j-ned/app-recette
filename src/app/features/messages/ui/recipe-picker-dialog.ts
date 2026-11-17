import { Component, computed, inject, output, signal } from '@angular/core';
import { FormField, FormRoot, form, required } from '@angular/forms/signals';
import { RecipeService } from '../../../core/services/recipe.service';
import { ModalDialog } from '../../../shared/ui/dialog/modal-dialog';
import { focusFirstInvalidField } from '../../auth/ui/auth-form-rules';
import { type PickableRecipe, pickableRecipes } from '../domain/recipe-picker';
import { SECONDARY_BUTTON_CLASS } from './secondary-button';

const DIALOG_CLASS =
  'app-dialog m-auto w-[min(28rem,calc(100vw-2rem))] max-h-[calc(100dvh-2rem)] border-0 bg-transparent p-0 text-white backdrop:bg-black/80';
const PANEL_CLASS =
  'space-y-4 rounded-xl border border-zinc-800 bg-zinc-900 p-6 text-sm text-zinc-300';

@Component({
  selector: 'app-recipe-picker-dialog',
  imports: [ModalDialog, FormRoot, FormField],
  template: `
    @if (catalogueUnavailable()) {
      <dialog
        appModalDialog
        aria-modal="true"
        aria-labelledby="recipe-picker-title"
        [initialFocus]="closeButton"
        (dismissed)="dismissed.emit()"
        [class]="dialogClass"
      >
        <div [class]="panelClass">
          <h2 id="recipe-picker-title" class="text-lg font-bold text-white">Citer une recette</h2>
          <p>Les recettes n’ont pas pu être chargées.</p>
          <div class="flex justify-end">
            <button #closeButton type="button" (click)="dismissed.emit()" [class]="buttonClass">
              Fermer
            </button>
          </div>
        </div>
      </dialog>
    } @else {
      <dialog
        appModalDialog
        aria-modal="true"
        aria-labelledby="recipe-picker-title"
        [initialFocus]="searchField"
        (dismissed)="dismissed.emit()"
        [class]="dialogClass"
      >
        <form [formRoot]="pickerForm" [class]="panelClass">
          <h2 id="recipe-picker-title" class="text-lg font-bold text-white">Citer une recette</h2>
          <div class="space-y-1">
            <label for="recipe-picker-search" class="block font-semibold text-zinc-300"
              >Rechercher une recette</label
            >
            <input
              #searchField
              id="recipe-picker-search"
              type="search"
              [formField]="pickerForm.query"
              class="w-full rounded-md border border-zinc-500 bg-zinc-900 px-3 py-2 text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            />
          </div>
          @if (choices().length === 0) {
            <p>Aucune recette ne correspond à votre recherche.</p>
          } @else {
            <fieldset
              class="space-y-2"
              [attr.aria-describedby]="choiceError() === null ? null : 'recipe-picker-error'"
            >
              <legend class="mb-1 font-semibold">Recette à citer</legend>
              @for (choice of choices(); track choice.id) {
                <label class="flex items-center gap-2">
                  <input
                    type="radio"
                    [value]="choice.id"
                    [formField]="pickerForm.recipeId"
                    class="accent-red-600"
                  />
                  {{ choice.title }}
                </label>
              }
            </fieldset>
          }
          @if (choiceError(); as message) {
            <p id="recipe-picker-error" class="text-red-300">{{ message }}</p>
          }
          <div class="flex flex-col gap-3 pt-2 sm:flex-row sm:justify-end">
            <button
              type="submit"
              class="cursor-pointer rounded-lg bg-red-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              Citer
            </button>
            <button type="button" (click)="dismissed.emit()" [class]="buttonClass">Annuler</button>
          </div>
        </form>
      </dialog>
    }
  `,
})
export class RecipePickerDialog {
  readonly confirmed = output<PickableRecipe>();
  readonly dismissed = output();

  private readonly recipes = inject(RecipeService);

  protected readonly dialogClass = DIALOG_CLASS;
  protected readonly panelClass = PANEL_CLASS;
  protected readonly buttonClass = SECONDARY_BUTTON_CLASS;
  protected readonly catalogueUnavailable = this.recipes.catalogueUnavailable;

  private readonly draft = signal({ query: '', recipeId: '' });
  protected readonly pickerForm = form(
    this.draft,
    (path) => {
      required(path.recipeId, { message: 'Choisissez une recette.' });
    },
    { submission: { action: () => this.confirm(), onInvalid: focusFirstInvalidField } },
  );

  protected readonly choices = computed(() =>
    pickableRecipes(this.recipes.recipes(), this.draft().query),
  );
  protected readonly choiceError = computed(() => {
    const field = this.pickerForm.recipeId();
    return field.touched() ? (field.errors()[0]?.message ?? null) : null;
  });

  private confirm(): Promise<void> {
    const { recipeId } = this.draft();
    const chosen = this.recipes.recipes().find(({ id }) => id === recipeId);
    if (chosen !== undefined) this.confirmed.emit({ id: chosen.id, title: chosen.title });
    return Promise.resolve();
  }
}
