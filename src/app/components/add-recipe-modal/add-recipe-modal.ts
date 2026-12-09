import {
  Component,
  DOCUMENT,
  DestroyRef,
  ElementRef,
  afterNextRender,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import * as z from 'zod';
import { PhotoUploadField } from '../../features/uploads/ui/photo-upload-field';
import { VisibleToField } from '../../features/recipe-visibility/ui/visible-to-field';
import type { VisibleTo } from '../../core/models/recipe-visibility.model';
import { ActivatedRoute, Router } from '@angular/router';
import { RecipeService } from '../../core/services/recipe.service';
import {
  NewRecipeRequestSchema,
  RecipeCategory,
  RecipeDifficulty,
} from '../../core/models/recipe.model';

interface IngredientLine {
  readonly id: number;
  name: string;
  amount: string;
}

interface StepLine {
  readonly id: number;
  title: string;
  instruction: string;
  tip: string;
}

@Component({
  selector: 'app-add-recipe-modal',
  imports: [FormsModule, PhotoUploadField, VisibleToField],
  template: `
    <div
      class="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex justify-center items-start overflow-y-auto p-2 sm:p-4 md:p-6 animate-fadeIn"
      tabindex="-1"
      (click)="onBackdropClick($event)"
      (keydown.escape)="close()"
    >
      <div
        #dialog
        role="dialog"
        aria-modal="true"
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
              [(ngModel)]="importUrl"
              placeholder="Ex: https://www.marmiton.org/recettes/recette_..."
              class="flex-1 bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-white placeholder-zinc-500 text-xs sm:text-sm focus:outline-none focus:border-red-500"
            />
            <button
              type="button"
              (click)="importFromUrl()"
              [disabled]="isImporting() || !importUrl.trim()"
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
        <form (ngSubmit)="submitRecipe()" class="p-6 space-y-6">
          @if (errorMessage()) {
            <div
              class="p-3 bg-red-950/80 border border-red-800 rounded-lg text-red-200 text-sm flex items-center gap-2"
            >
              <span>⚠️</span>
              <span>{{ errorMessage() }}</span>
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
                [(ngModel)]="title"
                id="add-recipe-title"
                name="title"
                placeholder="Ex: Tarte aux poireaux et aux lardons"
                class="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-white placeholder-zinc-600 focus:outline-none focus:border-red-500"
                required
              />
            </div>

            <div>
              <label
                for="add-recipe-synopsis"
                class="block text-xs font-semibold text-zinc-400 mb-1"
              >
                Synopsis accrocheur (description) *
              </label>
              <textarea
                [(ngModel)]="synopsis"
                id="add-recipe-synopsis"
                name="synopsis"
                rows="2"
                placeholder="Racontez votre plat en quelques lignes savoureuses..."
                class="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-white placeholder-zinc-600 focus:outline-none focus:border-red-500"
                required
              ></textarea>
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
                [(ngModel)]="imageUrl"
                id="add-recipe-imageUrl"
                name="imageUrl"
                placeholder="https://..."
                class="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-white placeholder-zinc-600 focus:outline-none focus:border-red-500"
                required
              />

              <!-- Aperçu image si présente -->
              @if (imageUrl && imageUrl !== uploadedPhotoUrl()) {
                <div
                  class="mt-2 relative w-32 h-20 rounded-lg overflow-hidden border border-zinc-700 bg-zinc-950"
                >
                  <img [src]="imageUrl" alt="Aperçu" class="w-full h-full object-cover" />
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
                    (click)="imageUrl = preset.url"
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
                  [(ngModel)]="category"
                  id="add-recipe-category"
                  name="category"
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
                  [(ngModel)]="difficulty"
                  id="add-recipe-difficulty"
                  name="difficulty"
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
                  [(ngModel)]="prepTimeMinutes"
                  id="add-recipe-prepTimeMinutes"
                  name="prepTimeMinutes"
                  min="0"
                  class="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-red-500 text-sm"
                />
              </div>

              <div>
                <label
                  for="add-recipe-cookTimeMinutes"
                  class="block text-xs font-semibold text-zinc-400 mb-1"
                  >Cuisson (min)</label
                >
                <input
                  type="number"
                  [(ngModel)]="cookTimeMinutes"
                  id="add-recipe-cookTimeMinutes"
                  name="cookTimeMinutes"
                  min="0"
                  class="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-red-500 text-sm"
                />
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
                  [(ngModel)]="servings"
                  id="add-recipe-servings"
                  name="servings"
                  min="1"
                  class="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-white focus:outline-none focus:border-red-500 text-sm"
                />
              </div>

              <div>
                <label
                  for="add-recipe-tagsString"
                  class="block text-xs font-semibold text-zinc-400 mb-1"
                  >Tags (séparés par virgule)</label
                >
                <input
                  type="text"
                  [(ngModel)]="tagsString"
                  id="add-recipe-tagsString"
                  name="tagsString"
                  placeholder="Ex: Épicé, Tarte, Familial"
                  class="w-full bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-2 text-white placeholder-zinc-600 focus:outline-none focus:border-red-500 text-sm"
                />
              </div>
            </div>
          </div>

          <!-- 3. Ingrédients dynamiques -->
          <div class="space-y-3 pt-4 border-t border-zinc-800">
            <div class="flex items-center justify-between">
              <h3 class="text-sm font-bold text-red-500 uppercase tracking-widest">
                3. Ingrédients ({{ ingredients.length }})
              </h3>
              <button
                type="button"
                (click)="addIngredient()"
                class="text-xs bg-zinc-800 hover:bg-zinc-700 text-white font-semibold px-2.5 py-1 rounded cursor-pointer transition-colors"
              >
                + Ajouter ingrédient
              </button>
            </div>

            <div class="space-y-2">
              @for (ing of ingredients; track ing.id; let i = $index) {
                <div class="flex items-center gap-2">
                  <input
                    type="text"
                    [(ngModel)]="ing.name"
                    [name]="'ing_name_' + ing.id"
                    placeholder="Nom (ex: Poireaux)"
                    class="flex-2 bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-1.5 text-white text-sm focus:outline-none focus:border-red-500"
                  />
                  <input
                    type="text"
                    [(ngModel)]="ing.amount"
                    [name]="'ing_amount_' + ing.id"
                    placeholder="Quantité (ex: 3 pièces)"
                    class="flex-1 bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-1.5 text-white text-sm focus:outline-none focus:border-red-500"
                  />
                  @if (ingredients.length > 1) {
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
              }
            </div>
          </div>

          <!-- 4. Étapes dynamiques -->
          <div class="space-y-3 pt-4 border-t border-zinc-800">
            <div class="flex items-center justify-between">
              <h3 class="text-sm font-bold text-red-500 uppercase tracking-widest">
                4. Les Étapes / Épisodes ({{ steps.length }})
              </h3>
              <button
                type="button"
                (click)="addStep()"
                class="text-xs bg-zinc-800 hover:bg-zinc-700 text-white font-semibold px-2.5 py-1 rounded cursor-pointer transition-colors"
              >
                + Ajouter une étape
              </button>
            </div>

            <div class="space-y-4">
              @for (step of steps; track step.id; let i = $index) {
                <div class="p-3 bg-zinc-950/70 border border-zinc-800 rounded-xl space-y-2">
                  <div class="flex items-center justify-between">
                    <span class="text-xs font-bold text-zinc-400">Étape {{ i + 1 }}</span>
                    @if (steps.length > 1) {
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
                    [(ngModel)]="step.title"
                    [name]="'step_title_' + step.id"
                    placeholder="Titre de l'étape"
                    class="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-1.5 text-white text-xs focus:outline-none focus:border-red-500"
                  />

                  <textarea
                    [(ngModel)]="step.instruction"
                    [name]="'step_inst_' + step.id"
                    rows="2"
                    placeholder="Instructions précises..."
                    class="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-1.5 text-white text-xs focus:outline-none focus:border-red-500"
                    required
                  ></textarea>

                  <input
                    type="text"
                    [(ngModel)]="step.tip"
                    [name]="'step_tip_' + step.id"
                    placeholder="Astuce du Chef (optionnel)"
                    class="w-full bg-zinc-900/60 border border-zinc-800 rounded-lg px-3 py-1 text-amber-300/90 text-xs focus:outline-none focus:border-amber-500 placeholder-zinc-600"
                  />
                </div>
              }
            </div>
          </div>

          <div class="pt-4 border-t border-zinc-800">
            <app-visible-to-field [(value)]="visibleTo" [proposedGroupId]="proposedGroupId" />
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
              [disabled]="isSubmitting()"
              class="px-6 py-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold text-sm shadow-lg shadow-red-600/30 transition-transform hover:scale-105 active:scale-95 disabled:opacity-50 cursor-pointer"
            >
              {{ isSubmitting() ? 'Enregistrement...' : 'Publier sur RecetteFlix' }}
            </button>
          </div>
        </form>
      </div>
    </div>
  `,
})
export class AddRecipeModalComponent {
  protected readonly recipeService = inject(RecipeService);
  private readonly router = inject(Router);
  private readonly dialog = viewChild.required<ElementRef<HTMLElement>>('dialog');
  private readonly importField = viewChild.required<ElementRef<HTMLInputElement>>('importField');
  private readonly query = inject(ActivatedRoute).snapshot.queryParamMap;
  private readonly opensOnImport = this.query.get('import') === '1';
  protected readonly proposedGroupId = z.uuid().safeParse(this.query.get('groupe')).data ?? null;
  private readonly exitCommands =
    this.query.get('depuis') === 'groupe' && this.proposedGroupId !== null
      ? ['/groupes', this.proposedGroupId]
      : ['/'];
  private readonly opener = inject(DOCUMENT).activeElement;
  protected readonly categories = this.recipeService.categories;

  constructor() {
    afterNextRender(() => {
      const target = this.opensOnImport ? this.importField() : this.dialog();
      target.nativeElement.focus({ preventScroll: true });
    });
    inject(DestroyRef).onDestroy(() => {
      if (this.opener instanceof HTMLElement && this.opener.isConnected) this.opener.focus();
    });
  }

  // URL import
  protected importUrl = '';
  protected readonly isImporting = signal<boolean>(false);

  protected title = '';
  protected synopsis = '';
  protected imageUrl =
    'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?auto=format&fit=crop&w=1200&q=80';
  protected category: RecipeCategory = 'Tendances';
  protected difficulty: RecipeDifficulty = 'Facile';
  // `null` quand le champ number est vidé (NumberValueAccessor) : Zod le rejette à la soumission.
  protected prepTimeMinutes: number | null = 15;
  protected cookTimeMinutes: number | null = 20;
  protected servings: number | null = 4;
  protected tagsString = 'Maison, Gourmand';

  // Chaque ligne garde son identifiant : sans lui, supprimer une ligne du milieu recycle les champs des suivantes.
  private nextLineId = 0;

  protected ingredients: IngredientLine[] = [
    this.ingredientLine('', ''),
    this.ingredientLine('', ''),
  ];

  protected steps: StepLine[] = [this.stepLine('Préparation', '', '')];

  protected readonly visibleTo = signal<VisibleTo>({ kind: 'public' });

  protected readonly uploadedPhotoUrl = signal<string | null>(null);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly isSubmitting = signal<boolean>(false);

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

  protected usePhoto(publicUrl: string): void {
    this.imageUrl = publicUrl;
    this.uploadedPhotoUrl.set(publicUrl);
  }

  protected forgetPhoto(): void {
    if (this.imageUrl === this.uploadedPhotoUrl()) this.imageUrl = '';
    this.uploadedPhotoUrl.set(null);
  }

  protected loadMarmitonSample(): void {
    this.importUrl =
      'https://www.marmiton.org/recettes/recette_tarte-aux-poireaux-et-aux-lardons_12850.aspx';
    void this.importFromUrl();
  }

  protected async importFromUrl(): Promise<void> {
    if (!this.importUrl.trim()) return;

    this.isImporting.set(true);
    this.errorMessage.set(null);

    const imported = await this.recipeService.importRecipeFromUrl(this.importUrl.trim());
    this.isImporting.set(false);
    if (imported === null) return;

    this.title = imported.title;
    this.synopsis = imported.synopsis;
    this.category = imported.category;
    this.imageUrl = imported.imageUrl;
    this.prepTimeMinutes = imported.prepTimeMinutes;
    this.cookTimeMinutes = imported.cookTimeMinutes;
    this.servings = imported.servings;
    this.difficulty = imported.difficulty;
    this.tagsString = imported.tags.join(', ');

    this.ingredients = imported.ingredients.map((i) => this.ingredientLine(i.name, i.amount));

    this.steps = imported.steps.map((s) =>
      this.stepLine(s.title || `Étape ${s.order}`, s.instruction, s.tip || ''),
    );
  }

  private ingredientLine(name: string, amount: string): IngredientLine {
    return { id: this.nextLineId++, name, amount };
  }

  private stepLine(title: string, instruction: string, tip: string): StepLine {
    return { id: this.nextLineId++, title, instruction, tip };
  }

  protected addIngredient(): void {
    this.ingredients.push(this.ingredientLine('', ''));
  }

  protected removeIngredient(index: number): void {
    if (this.ingredients.length > 1) {
      this.ingredients.splice(index, 1);
    }
  }

  protected addStep(): void {
    this.steps.push(this.stepLine(`Étape ${this.steps.length + 1}`, '', ''));
  }

  protected removeStep(index: number): void {
    if (this.steps.length > 1) {
      this.steps.splice(index, 1);
    }
  }

  protected async submitRecipe(): Promise<void> {
    this.errorMessage.set(null);

    const validIngredients = this.ingredients
      .map((i) => ({ name: i.name.trim(), amount: i.amount.trim() }))
      .filter((i) => i.name.length > 0 && i.amount.length > 0);

    const validSteps = this.steps
      .map((s, index) => ({
        order: index + 1,
        title: s.title.trim() || `Étape ${index + 1}`,
        instruction: s.instruction.trim(),
        tip: s.tip.trim() || undefined,
      }))
      .filter((s) => s.instruction.length > 0);

    const tags = this.tagsString
      .split(',')
      .map((t) => t.trim())
      .filter((t) => t.length > 0);

    const inputData = {
      title: this.title.trim(),
      synopsis: this.synopsis.trim(),
      category: this.category,
      imageUrl: this.imageUrl.trim(),
      prepTimeMinutes: this.prepTimeMinutes,
      cookTimeMinutes: this.cookTimeMinutes,
      servings: this.servings,
      difficulty: this.difficulty,
      tags,
      ingredients: validIngredients,
      steps: validSteps,
      visibleTo: this.visibleTo(),
    };

    const parsed = NewRecipeRequestSchema.safeParse(inputData);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      this.errorMessage.set(
        issue ? `${issue.path.join('.')}: ${issue.message}` : 'Formulaire invalide',
      );
      return;
    }

    this.isSubmitting.set(true);
    const created = await this.recipeService.createRecipe(parsed.data);
    this.isSubmitting.set(false);
    if (created === null) return;
    await this.close();
  }

  protected onBackdropClick(event: MouseEvent): void {
    if (event.target !== event.currentTarget) return;
    void this.close();
  }

  protected async close(): Promise<void> {
    await this.router.navigate(this.exitCommands);
  }
}
