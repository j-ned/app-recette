import { Component, computed, inject, signal } from '@angular/core';
import {
  type FieldState,
  type ReadonlyFieldTree,
  FormField,
  FormRoot,
  type ValidationError,
  form,
  validateTree,
} from '@angular/forms/signals';
import { ActivatedRoute, Router } from '@angular/router';
import * as z from 'zod';
import { ConfirmationFacade } from '../../core/dialogs/confirmation.facade';
import { RecipeService } from '../../core/services/recipe.service';
import { focusFirstInvalidField } from '../../features/auth/ui/auth-form-rules';
import { VisibleToField } from '../../features/recipe-visibility/ui/visible-to-field';
import { PhotoUploadField } from '../../features/uploads/ui/photo-upload-field';
import { ModalSurface } from '../../shared/ui/dialog/modal-surface';
import {
  type DraftTarget,
  type StudioDraft,
  draftFromImport,
  draftIssues,
  emptyStudioDraft,
  hasEntry,
  parseDraft,
} from './studio-draft';
import type { KeepsEntry } from './keep-entry.guard';

const firstError = (field: FieldState<unknown>): string | null =>
  field.errors()[0]?.message ?? null;

const shownError = (field: FieldState<unknown>): string | null =>
  field.touched() ? firstError(field) : null;

function fieldAt(tree: ReadonlyFieldTree<StudioDraft>, target: DraftTarget) {
  switch (target.kind) {
    case 'form':
      return tree;
    case 'field':
      return tree[target.name];
    case 'ingredient':
      return tree.ingredients[target.line]?.[target.column] ?? tree.ingredients;
    case 'step':
      return tree.steps[target.line]?.[target.column] ?? tree.steps;
  }
}

@Component({
  selector: 'app-add-recipe-modal',
  imports: [FormRoot, FormField, ModalSurface, PhotoUploadField, VisibleToField],
  host: { '(window:beforeunload)': 'warnBeforeUnload($event)' },
  template: `
    <div
      class="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex justify-center items-start overflow-y-auto p-2 pb-32 sm:p-4 sm:pb-32 md:p-6 md:pb-32 animate-fadeIn"
      tabindex="-1"
      (click)="onBackdropClick($event)"
      (keydown.escape)="close()"
    >
      <div
        #dialog
        appModalSurface
        [initialFocus]="opensOnImport ? importField : dialog"
        aria-labelledby="add-recipe-heading"
        tabindex="-1"
        class="relative w-full max-w-3xl bg-zinc-900 border border-zinc-800 rounded-2xl overflow-hidden shadow-2xl my-6 text-white animate-scaleUp focus:outline-none"
      >
        <!-- Header Modal -->
        <div
          class="px-6 py-5 border-b border-zinc-800 flex items-center justify-between bg-zinc-950/80"
        >
          <div class="flex items-center gap-2">
            <span class="w-3 h-3 rounded-full bg-red-600"></span>
            <h2
              id="add-recipe-heading"
              class="text-xl font-black text-white uppercase tracking-wider"
            >
              RECETTEFLIX <span class="text-red-500 font-bold">STUDIO</span>
            </h2>
          </div>
          <button
            type="button"
            (click)="close()"
            aria-label="Fermer"
            class="w-8 h-8 rounded-full bg-zinc-800 hover:bg-zinc-700 text-zinc-300 hover:text-white flex items-center justify-center cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            ✕
          </button>
        </div>

        <!-- Section Import automatique par URL -->
        <div
          class="p-6 bg-gradient-to-r from-red-950/40 via-zinc-900 to-zinc-950 border-b border-zinc-800 space-y-3"
        >
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-2">
              <span class="text-lg">⚡</span>
              <label
                for="add-recipe-importUrl"
                class="text-sm font-bold text-white uppercase tracking-wider"
              >
                Importer depuis un lien (Marmiton, 750g, blogs...)
              </label>
            </div>
            <span
              class="text-[11px] text-zinc-400 bg-zinc-800/80 px-2 py-0.5 rounded border border-zinc-700"
            >
              Sans vidéo
            </span>
          </div>

          <div class="flex flex-col sm:flex-row gap-2">
            <input
              #importField
              id="add-recipe-importUrl"
              type="url"
              [formField]="importForm.url"
              placeholder="Ex: https://www.marmiton.org/recettes/recette_..."
              class="flex-1 bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-white placeholder-zinc-500 text-xs sm:text-sm focus:outline-none focus:border-red-500"
            />
            <button
              type="button"
              (click)="importFromUrl()"
              [disabled]="!canImport()"
              class="bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-bold px-4 py-2 rounded-lg text-xs sm:text-sm shadow-md transition-transform hover:scale-105 active:scale-95 flex items-center justify-center gap-2 cursor-pointer"
            >
              @if (isImporting()) {
                <span
                  class="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"
                ></span>
                <span>Extraction...</span>
              } @else {
                <span>⚡ Importer</span>
              }
            </button>
          </div>

          <!-- Suggestion rapide Marmiton -->
          <div class="flex items-center gap-2 text-xs text-zinc-400">
            <span>Exemple en 1 clic :</span>
            <button
              type="button"
              (click)="loadMarmitonSample()"
              class="text-red-400 hover:text-red-300 underline cursor-pointer"
            >
              Tarte aux poireaux & lardons (Marmiton)
            </button>
          </div>
        </div>

        <!-- Formulaire -->
        <form [formRoot]="studio" class="p-6 space-y-6">
          @if (refused() && studio().invalid()) {
            <div
              role="alert"
              class="p-3 bg-red-950/80 border border-red-800 rounded-lg text-red-200 text-sm flex items-center gap-2"
            >
              <span aria-hidden="true">⚠️</span>
              <span>Corrigez les champs signalés avant de publier.</span>
            </div>
          }

          <!-- 1. Informations générales -->
          <div class="space-y-4">
            <h3 class="text-sm font-bold text-red-500 uppercase tracking-widest">
              1. L'Affiche & Le Synopsis
            </h3>

            <div>
              <label for="add-recipe-title" class="block text-xs font-semibold text-zinc-400 mb-1">
                Titre de la recette *
              </label>
              <input
                type="text"
                [formField]="studio.title"
                [attr.aria-invalid]="errors().title !== null"
                [attr.aria-describedby]="errors().title === null ? null : 'add-recipe-title-error'"
                aria-required="true"
                id="add-recipe-title"
                placeholder="Ex: Tarte aux poireaux et aux lardons"
                class="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-white placeholder-zinc-600 focus:outline-none focus:border-red-500"
              />
              @if (errors().title; as message) {
                <p id="add-recipe-title-error" class="mt-1 text-xs text-red-300">{{ message }}</p>
              }
            </div>

            <div>
              <label
                for="add-recipe-synopsis"
                class="block text-xs font-semibold text-zinc-400 mb-1"
              >
                Synopsis accrocheur (description) *
              </label>
              <textarea
                [formField]="studio.synopsis"
                [attr.aria-invalid]="errors().synopsis !== null"
                [attr.aria-describedby]="
                  errors().synopsis === null ? null : 'add-recipe-synopsis-error'
                "
                aria-required="true"
                id="add-recipe-synopsis"
                rows="2"
                placeholder="Racontez votre plat en quelques lignes savoureuses..."
                class="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-white placeholder-zinc-600 focus:outline-none focus:border-red-500"
              ></textarea>
              @if (errors().synopsis; as message) {
                <p id="add-recipe-synopsis-error" class="mt-1 text-xs text-red-300">
                  {{ message }}
                </p>
              }
            </div>

            <app-photo-upload-field
              purpose="recipe"
              label="Envoyer une photo"
              (uploaded)="usePhoto($event.publicUrl)"
              (cleared)="forgetPhoto()"
            />

            <!-- Image URL & Presets rapides -->
            <div>
              <label
                for="add-recipe-imageUrl"
                class="block text-xs font-semibold text-zinc-400 mb-1"
              >
                URL de l'image (haute résolution) *
              </label>
              <input
                type="url"
                [formField]="studio.imageUrl"
                [attr.aria-invalid]="errors().imageUrl !== null"
                [attr.aria-describedby]="
                  errors().imageUrl === null ? null : 'add-recipe-imageUrl-error'
                "
                aria-required="true"
                id="add-recipe-imageUrl"
                placeholder="https://..."
                class="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-white placeholder-zinc-600 focus:outline-none focus:border-red-500"
              />
              @if (errors().imageUrl; as message) {
                <p id="add-recipe-imageUrl-error" class="mt-1 text-xs text-red-300">
                  {{ message }}
                </p>
              }

              <!-- Aperçu image si présente -->
              @if (previewUrl(); as preview) {
                <div
                  class="mt-2 relative w-32 h-20 rounded-lg overflow-hidden border border-zinc-700 bg-zinc-950"
                >
                  <img [src]="preview" alt="Aperçu" class="w-full h-full object-cover" />
                  <span
                    class="absolute bottom-1 right-1 bg-black/70 text-[9px] px-1 rounded text-zinc-300"
                    >Image</span
                  >
                </div>
              }

              <!-- Presets d'images en 1 clic -->
              <div class="mt-2 flex flex-wrap items-center gap-1.5">
                <span class="text-[11px] text-zinc-400">Suggestions photos en 1 clic :</span>
                @for (preset of imagePresets; track preset.label) {
                  <button
                    type="button"
                    (click)="useImage(preset.url)"
                    class="text-[11px] bg-zinc-800 hover:bg-zinc-700 text-zinc-300 px-2 py-0.5 rounded cursor-pointer transition-colors"
                  >
                    {{ preset.label }}
                  </button>
                }
              </div>
            </div>
          </div>

          <!-- 2. Caractéristiques & Métadonnées -->
          <div class="space-y-4 pt-4 border-t border-zinc-800">
            <h3 class="text-sm font-bold text-red-500 uppercase tracking-widest">
              2. Format & Durée
            </h3>

            <div class="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <label
                  for="add-recipe-category"
                  class="block text-xs font-semibold text-zinc-400 mb-1"
                  >Catégorie *</label
                >
                <select
                  [formField]="studio.category"
                  id="add-recipe-category"
                  class="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-2 text-white focus:outline-none focus:border-red-500 text-sm"
                >
                  @for (cat of categories; track cat) {
                    <option [value]="cat">{{ cat }}</option>
                  }
                </select>
              </div>

              <div>
                <label
                  for="add-recipe-difficulty"
                  class="block text-xs font-semibold text-zinc-400 mb-1"
                  >Difficulté *</label
                >
                <select
                  [formField]="studio.difficulty"
                  id="add-recipe-difficulty"
                  class="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-2.5 py-2 text-white focus:outline-none focus:border-red-500 text-sm"
                >
                  <option value="Facile">Facile</option>
                  <option value="Moyen">Moyen</option>
                  <option value="Difficile">Difficile</option>
                </select>
              </div>

              <div>
                <label
                  for="add-recipe-prepTimeMinutes"
                  class="block text-xs font-semibold text-zinc-400 mb-1"
                  >Préparation (min)</label
                >
                <input
                  type="number"
                  [formField]="studio.prepTimeMinutes"
                  [attr.aria-invalid]="errors().prepTimeMinutes !== null"
                  [attr.aria-describedby]="
                    errors().prepTimeMinutes === null ? null : 'add-recipe-prepTimeMinutes-error'
                  "
                  id="add-recipe-prepTimeMinutes"
                  class="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-red-500 text-sm"
                />
                @if (errors().prepTimeMinutes; as message) {
                  <p id="add-recipe-prepTimeMinutes-error" class="mt-1 text-xs text-red-300">
                    {{ message }}
                  </p>
                }
              </div>

              <div>
                <label
                  for="add-recipe-cookTimeMinutes"
                  class="block text-xs font-semibold text-zinc-400 mb-1"
                  >Cuisson (min)</label
                >
                <input
                  type="number"
                  [formField]="studio.cookTimeMinutes"
                  [attr.aria-invalid]="errors().cookTimeMinutes !== null"
                  [attr.aria-describedby]="
                    errors().cookTimeMinutes === null ? null : 'add-recipe-cookTimeMinutes-error'
                  "
                  id="add-recipe-cookTimeMinutes"
                  class="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-red-500 text-sm"
                />
                @if (errors().cookTimeMinutes; as message) {
                  <p id="add-recipe-cookTimeMinutes-error" class="mt-1 text-xs text-red-300">
                    {{ message }}
                  </p>
                }
              </div>
            </div>

            <div class="grid grid-cols-2 gap-4">
              <div>
                <label
                  for="add-recipe-servings"
                  class="block text-xs font-semibold text-zinc-400 mb-1"
                  >Convives (parts)</label
                >
                <input
                  type="number"
                  [formField]="studio.servings"
                  [attr.aria-invalid]="errors().servings !== null"
                  [attr.aria-describedby]="
                    errors().servings === null ? null : 'add-recipe-servings-error'
                  "
                  id="add-recipe-servings"
                  class="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-red-500 text-sm"
                />
                @if (errors().servings; as message) {
                  <p id="add-recipe-servings-error" class="mt-1 text-xs text-red-300">
                    {{ message }}
                  </p>
                }
              </div>

              <div>
                <label
                  for="add-recipe-tagsString"
                  class="block text-xs font-semibold text-zinc-400 mb-1"
                  >Tags (séparés par virgule)</label
                >
                <input
                  type="text"
                  [formField]="studio.tagsString"
                  [attr.aria-invalid]="errors().tagsString !== null"
                  [attr.aria-describedby]="
                    errors().tagsString === null ? null : 'add-recipe-tagsString-error'
                  "
                  id="add-recipe-tagsString"
                  placeholder="Ex: Épicé, Tarte, Familial"
                  class="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-white placeholder-zinc-600 focus:outline-none focus:border-red-500 text-sm"
                />
                @if (errors().tagsString; as message) {
                  <p id="add-recipe-tagsString-error" class="mt-1 text-xs text-red-300">
                    {{ message }}
                  </p>
                }
              </div>
            </div>
          </div>

          <!-- 3. Ingrédients dynamiques -->
          <div class="space-y-3 pt-4 border-t border-zinc-800">
            <div class="flex items-center justify-between">
              <h3 class="text-sm font-bold text-red-500 uppercase tracking-widest">
                3. Ingrédients ({{ studio.ingredients.length }})
              </h3>
              <button
                type="button"
                (click)="addIngredient()"
                class="text-xs bg-zinc-800 hover:bg-zinc-700 text-white font-semibold px-2.5 py-1 rounded cursor-pointer transition-colors"
              >
                + Ajouter ingrédient
              </button>
            </div>

            @if (listErrors().ingredients; as message) {
              <p class="text-xs text-red-300">{{ message }}</p>
            }

            <div class="space-y-2">
              @for (ing of studio.ingredients; track ing; let i = $index) {
                <div class="flex items-center gap-2">
                  <input
                    type="text"
                    [formField]="ing.name"
                    aria-label="Nom de l’ingrédient"
                    placeholder="Nom (ex: Poireaux)"
                    class="flex-2 bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-1.5 text-white text-sm focus:outline-none focus:border-red-500"
                  />
                  <input
                    type="text"
                    [formField]="ing.amount"
                    aria-label="Quantité"
                    placeholder="Quantité (ex: 3 pièces)"
                    class="flex-1 bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-1.5 text-white text-sm focus:outline-none focus:border-red-500"
                  />
                  @if (studio.ingredients.length > 1) {
                    <button
                      type="button"
                      (click)="removeIngredient(i)"
                      class="text-zinc-400 hover:text-red-400 p-1 cursor-pointer"
                      title="Supprimer"
                    >
                      ✕
                    </button>
                  }
                </div>
                @if (lineError(ing.name(), ing.amount()); as message) {
                  <p class="text-xs text-red-300">{{ message }}</p>
                }
              }
            </div>
          </div>

          <!-- 4. Étapes dynamiques -->
          <div class="space-y-3 pt-4 border-t border-zinc-800">
            <div class="flex items-center justify-between">
              <h3 class="text-sm font-bold text-red-500 uppercase tracking-widest">
                4. Les Étapes / Épisodes ({{ studio.steps.length }})
              </h3>
              <button
                type="button"
                (click)="addStep()"
                class="text-xs bg-zinc-800 hover:bg-zinc-700 text-white font-semibold px-2.5 py-1 rounded cursor-pointer transition-colors"
              >
                + Ajouter une étape
              </button>
            </div>

            @if (listErrors().steps; as message) {
              <p class="text-xs text-red-300">{{ message }}</p>
            }

            <div class="space-y-4">
              @for (step of studio.steps; track step; let i = $index) {
                <div class="p-3 bg-zinc-950/70 border border-zinc-800 rounded-xl space-y-2">
                  <div class="flex items-center justify-between">
                    <span class="text-xs font-bold text-zinc-400">Étape {{ i + 1 }}</span>
                    @if (studio.steps.length > 1) {
                      <button
                        type="button"
                        (click)="removeStep(i)"
                        class="text-xs text-zinc-400 hover:text-red-400 cursor-pointer"
                      >
                        Supprimer
                      </button>
                    }
                  </div>

                  <input
                    type="text"
                    [formField]="step.title"
                    aria-label="Titre de l’étape"
                    placeholder="Titre de l'étape"
                    class="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-1.5 text-white text-xs focus:outline-none focus:border-red-500"
                  />

                  <textarea
                    [formField]="step.instruction"
                    aria-label="Instructions"
                    rows="2"
                    placeholder="Instructions précises..."
                    class="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-1.5 text-white text-xs focus:outline-none focus:border-red-500"
                  ></textarea>

                  <input
                    type="text"
                    [formField]="step.tip"
                    aria-label="Astuce du Chef"
                    placeholder="Astuce du Chef (optionnel)"
                    class="w-full bg-zinc-900/60 border border-zinc-800 rounded-lg px-3 py-1 text-amber-300/90 text-xs focus:outline-none focus:border-amber-500 placeholder-zinc-600"
                  />
                  @if (lineError(step.title(), step.instruction(), step.tip()); as message) {
                    <p class="text-xs text-red-300">{{ message }}</p>
                  }
                </div>
              }
            </div>
          </div>

          <div class="pt-4 border-t border-zinc-800">
            <app-visible-to-field
              [formField]="studio.visibleTo"
              [proposedGroupId]="proposedGroupId"
            />
          </div>

          <!-- Footer actions -->
          <div class="pt-4 border-t border-zinc-800 flex items-center justify-end gap-3">
            <button
              type="button"
              (click)="close()"
              class="px-5 py-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 font-semibold text-sm transition-colors cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              [disabled]="studio().submitting()"
              class="px-6 py-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold text-sm shadow-lg shadow-red-600/30 transition-transform hover:scale-105 active:scale-95 disabled:opacity-50 cursor-pointer"
            >
              {{ studio().submitting() ? 'Enregistrement...' : 'Publier sur RecetteFlix' }}
            </button>
          </div>
        </form>
      </div>
    </div>
  `,
})
export class AddRecipeModalComponent implements KeepsEntry {
  protected readonly recipeService = inject(RecipeService);
  private readonly confirmations = inject(ConfirmationFacade);
  private readonly router = inject(Router);
  private readonly query = inject(ActivatedRoute).snapshot.queryParamMap;
  protected readonly opensOnImport = this.query.get('import') === '1';
  protected readonly proposedGroupId = z.uuid().safeParse(this.query.get('groupe')).data ?? null;
  private readonly exitCommands =
    this.query.get('depuis') === 'groupe' && this.proposedGroupId !== null
      ? ['/groupes', this.proposedGroupId]
      : ['/'];
  protected readonly categories = this.recipeService.categories;

  protected readonly isImporting = signal(false);
  private readonly importDraft = signal({ url: '' });
  protected readonly importForm = form(this.importDraft);
  protected readonly canImport = computed(
    () => !this.isImporting() && this.importDraft().url.trim().length > 0,
  );

  private readonly draft = signal<StudioDraft>(emptyStudioDraft());
  private published = false;
  private lastImport: StudioDraft | undefined;
  /** Une publication a été refusée : les erreurs de liste et le rappel s'affichent. */
  protected readonly refused = signal(false);
  protected readonly studio = form(
    this.draft,
    (path) => {
      validateTree(path, ({ value, fieldTreeOf }) => {
        const tree = fieldTreeOf(path);
        return draftIssues(value()).map(({ target, message }) => ({
          kind: 'recipe',
          message,
          fieldTree: fieldAt(tree, target),
        }));
      });
    },
    {
      submission: {
        action: () => this.publish(),
        onInvalid: (tree) => {
          this.refused.set(true);
          focusFirstInvalidField(tree);
        },
      },
    },
  );

  protected readonly errors = computed(() => ({
    title: shownError(this.studio.title()),
    synopsis: shownError(this.studio.synopsis()),
    imageUrl: shownError(this.studio.imageUrl()),
    prepTimeMinutes: shownError(this.studio.prepTimeMinutes()),
    cookTimeMinutes: shownError(this.studio.cookTimeMinutes()),
    servings: shownError(this.studio.servings()),
    tagsString: shownError(this.studio.tagsString()),
  }));
  protected readonly listErrors = computed(() => ({
    ingredients: this.refused() ? firstError(this.studio.ingredients()) : null,
    steps: this.refused() ? firstError(this.studio.steps()) : null,
  }));
  protected readonly lineError = (...fields: readonly FieldState<string>[]): string | null =>
    fields.map(shownError).find((message) => message !== null) ?? null;

  protected readonly uploadedPhotoUrl = signal<string | null>(null);
  protected readonly previewUrl = computed(() => {
    const { imageUrl } = this.draft();
    return imageUrl && imageUrl !== this.uploadedPhotoUrl() ? imageUrl : null;
  });

  protected readonly imagePresets = [
    {
      label: '🥧 Quiche / Tarte',
      url: 'https://images.unsplash.com/photo-1551183053-bf91a1d81141?auto=format&fit=crop&w=1200&q=80',
    },
    {
      label: '🍕 Pizza Gourmande',
      url: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?auto=format&fit=crop&w=1200&q=80',
    },
    {
      label: '🍣 Plateau Sushi',
      url: 'https://images.unsplash.com/photo-1579871494447-9811cf80d66c?auto=format&fit=crop&w=1200&q=80',
    },
    {
      label: '🥗 Salade Fraîcheur',
      url: 'https://images.unsplash.com/photo-1512621776951-a57141f2eefd?auto=format&fit=crop&w=1200&q=80',
    },
    {
      label: '🍰 Gâteau / Pâtisserie',
      url: 'https://images.unsplash.com/photo-1533134242443-d4fd215305ad?auto=format&fit=crop&w=1200&q=80',
    },
  ];

  protected useImage(url: string): void {
    this.studio.imageUrl().value.set(url);
  }

  protected usePhoto(publicUrl: string): void {
    this.useImage(publicUrl);
    this.uploadedPhotoUrl.set(publicUrl);
  }

  protected forgetPhoto(): void {
    if (this.draft().imageUrl === this.uploadedPhotoUrl()) this.useImage('');
    this.uploadedPhotoUrl.set(null);
  }

  protected loadMarmitonSample(): void {
    this.importDraft.set({
      url: 'https://www.marmiton.org/recettes/recette_tarte-aux-poireaux-et-aux-lardons_12850.aspx',
    });
    void this.importFromUrl();
  }

  protected async importFromUrl(): Promise<void> {
    const url = this.importDraft().url.trim();
    if (!url || !(await this.mayReplaceEntry())) return;

    this.isImporting.set(true);
    const imported = await this.recipeService.importRecipeFromUrl(url);
    this.isImporting.set(false);
    if (imported === null) return;

    this.refused.set(false);
    this.lastImport = draftFromImport(imported, this.draft().visibleTo);
    this.studio().reset(this.lastImport);
  }

  private mayReplaceEntry(): boolean | Promise<boolean> {
    if (!hasEntry(this.draft(), this.lastImport)) return true;
    return this.confirmations.ask({
      title: 'Remplacer votre saisie ?',
      message: 'La recette importée remplacera ce que vous avez déjà saisi.',
      confirmLabel: 'Remplacer',
    });
  }

  protected addIngredient(): void {
    this.studio.ingredients().value.update((lines) => [...lines, { name: '', amount: '' }]);
  }

  protected removeIngredient(index: number): void {
    this.studio
      .ingredients()
      .value.update((lines) => (lines.length > 1 ? lines.filter((_, at) => at !== index) : lines));
  }

  protected addStep(): void {
    this.studio
      .steps()
      .value.update((lines) => [
        ...lines,
        { title: `Étape ${String(lines.length + 1)}`, instruction: '', tip: '' },
      ]);
  }

  protected removeStep(index: number): void {
    this.studio
      .steps()
      .value.update((lines) => (lines.length > 1 ? lines.filter((_, at) => at !== index) : lines));
  }

  private async publish(): Promise<ValidationError | undefined> {
    const parsed = parseDraft(this.draft());
    if (!parsed.ok) return { kind: 'recipe', message: 'Formulaire invalide' };
    const created = await this.recipeService.createRecipe(parsed.request);
    if (created === null) return undefined;
    this.published = true;
    await this.close();
    return undefined;
  }

  protected onBackdropClick(event: MouseEvent): void {
    if (event.target !== event.currentTarget) return;
    void this.close();
  }

  private wouldLoseEntry(): boolean {
    return !this.published && hasEntry(this.draft());
  }

  /** Fermeture ou rechargement de l'onglet : seul le navigateur peut poser la question. */
  protected warnBeforeUnload(event: Event): void {
    if (this.wouldLoseEntry()) event.preventDefault();
  }

  canLeave(): boolean | Promise<boolean> {
    if (!this.wouldLoseEntry()) return true;
    return this.confirmations.ask({
      title: 'Quitter sans publier ?',
      message: 'La recette en cours de saisie sera perdue.',
      confirmLabel: 'Quitter',
    });
  }

  protected async close(): Promise<void> {
    await this.router.navigate(this.exitCommands);
  }
}
