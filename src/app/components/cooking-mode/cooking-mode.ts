import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { RecipeService } from '../../core/services/recipe.service';
import { RecipeStep } from '../../core/models/recipe.model';
import { ModalSurface } from '../../shared/ui/dialog/modal-surface';
import { CookingCelebration } from '../../features/recipes/ui/cooking-celebration';
import { scaleStepText, servingsLabel } from '../../features/recipes/domain/servings-scale';

@Component({
  selector: 'app-cooking-mode',
  imports: [CookingCelebration, ModalSurface],
  template: `
    @if (recipeService.cookingModeRecipe(); as r) {
      <div
        appModalSurface
        [initialFocus]="stepHeading"
        aria-labelledby="cooking-mode-title"
        tabindex="-1"
        (keydown.escape)="quitOnEscape($event)"
        class="fixed inset-0 z-50 bg-black text-white flex flex-col justify-between p-4 sm:p-8 md:p-12 select-none animate-fadeIn"
      >
        <!-- Top bar : Titre et bouton Quitter -->
        <div class="flex items-center justify-between border-b border-zinc-800 pb-4">
          <div class="flex items-center gap-3">
            <span class="w-3 h-3 rounded-full bg-red-600 animate-pulse"></span>
            <span class="text-xs font-bold uppercase tracking-widest text-red-500">
              MODE CUISINE EN DIRECT
            </span>
            <span class="text-zinc-400">•</span>
            <h2
              id="cooking-mode-title"
              class="text-base sm:text-xl font-bold text-zinc-100 line-clamp-1"
            >
              {{ r.title }}
            </h2>
          </div>

          <button
            type="button"
            (click)="finish()"
            class="flex items-center gap-2 bg-zinc-900 hover:bg-zinc-800 text-zinc-300 hover:text-white px-4 py-2 rounded-lg border border-zinc-700 text-sm font-semibold transition-colors cursor-pointer"
          >
            <span>✕ Quitter le lecteur</span>
          </button>
        </div>

        <!-- Centre : Étape courante & Minuteur -->
        <div class="max-w-4xl mx-auto w-full my-auto py-8 space-y-8 text-center sm:text-left">
          <!-- Numéro d'épisode / étape -->
          <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div class="space-y-1">
              <span class="text-sm font-bold tracking-widest text-red-500 uppercase">
                ÉPISODE {{ currentStepIndex() + 1 }} SUR {{ r.steps.length }}
              </span>
              <h3
                #stepHeading
                tabindex="-1"
                class="text-2xl sm:text-4xl font-black text-white focus:outline-none"
              >
                {{ currentStep()?.title || 'Étape ' + (currentStepIndex() + 1) }}
              </h3>
              <p class="text-sm text-zinc-300">Pour {{ servingsLabel(servings()) }}</p>
            </div>

            <!-- Minuteur intégré -->
            <div
              class="bg-zinc-900/90 border border-zinc-800 rounded-xl p-3 flex items-center gap-3 justify-center"
            >
              <div class="text-2xl font-mono font-bold text-red-500">
                {{ formatTimer(timerSeconds()) }}
              </div>
              <div class="flex items-center gap-1.5">
                <button
                  type="button"
                  (click)="toggleTimer()"
                  class="px-3 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-xs font-bold transition-colors"
                >
                  {{ isTimerRunning() ? 'Pause' : 'Start' }}
                </button>
                <button
                  type="button"
                  (click)="resetTimer()"
                  class="px-2 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 text-xs text-zinc-400 hover:text-white"
                  title="Réinitialiser"
                >
                  ↺
                </button>
              </div>
            </div>
          </div>

          <!-- Instruction principale géante -->
          <div class="p-6 sm:p-10 rounded-2xl bg-zinc-950 border border-zinc-800/80 shadow-2xl">
            <p class="text-lg sm:text-2xl md:text-3xl font-medium leading-relaxed text-zinc-100">
              {{ currentInstruction() }}
            </p>

            @if (currentStep()?.tip) {
              <div
                class="mt-6 text-sm sm:text-base text-amber-300/90 bg-amber-500/10 border border-amber-500/20 rounded-xl p-4 flex items-center gap-3 text-left"
              >
                <span class="text-xl">💡</span>
                <span><strong>Astuce du Chef :</strong> {{ currentStep()?.tip }}</span>
              </div>
            }
          </div>
        </div>

        <!-- Bas de page : Contrôles de navigation et barre de progression rouge Netflix -->
        <div class="space-y-4">
          <!-- Boutons Précédent / Suivant -->
          <div class="flex items-center justify-between max-w-4xl mx-auto w-full">
            <button
              type="button"
              (click)="previousStep()"
              [disabled]="currentStepIndex() === 0"
              class="flex items-center gap-2 px-6 py-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-30 disabled:cursor-not-allowed font-bold text-sm sm:text-base transition-colors"
            >
              <span>&larr; Étape précédente</span>
            </button>

            @if (currentStepIndex() < r.steps.length - 1) {
              <button
                type="button"
                (click)="nextStep()"
                class="flex items-center gap-2 px-8 py-3 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-sm sm:text-base shadow-lg shadow-red-600/30 transition-transform hover:scale-105 active:scale-95"
              >
                <span>Étape suivante &rarr;</span>
              </button>
            } @else {
              <button
                type="button"
                (click)="finishCooking()"
                class="flex items-center gap-2 px-8 py-3 rounded-xl bg-green-600 hover:bg-green-700 text-white font-bold text-sm sm:text-base shadow-lg shadow-green-600/30 transition-transform hover:scale-105 active:scale-95"
              >
                <span>🎉 Recette terminée !</span>
              </button>
            }
          </div>

          <!-- Barre de progression rouge style Netflix -->
          <div class="w-full bg-zinc-900 h-2 rounded-full overflow-hidden">
            <div
              class="bg-red-600 h-full transition-all duration-300"
              [style.width.%]="progressPercentage()"
            ></div>
          </div>
        </div>

        @if (finished()) {
          <app-cooking-celebration [recipe]="r" (finish)="finish()" (restart)="restart()" />
        }
      </div>
    }
  `,
})
export class CookingModeComponent {
  protected readonly recipeService = inject(RecipeService);
  protected readonly servingsLabel = servingsLabel;
  protected readonly currentStepIndex = signal<number>(0);
  protected readonly finished = signal(false);
  private readonly stepHeading = viewChild<ElementRef<HTMLElement>>('stepHeading');
  private readonly injector = inject(Injector);

  // Timer state
  protected readonly timerSeconds = signal<number>(0);
  protected readonly isTimerRunning = signal<boolean>(false);
  private timerInterval: ReturnType<typeof setInterval> | null = null;

  protected readonly currentStep = computed<RecipeStep | undefined>(() => {
    const r = this.recipeService.cookingModeRecipe();
    if (!r) return undefined;
    return r.steps[this.currentStepIndex()];
  });

  protected readonly servings = computed(() => this.recipeService.cookingModeServings() ?? 0);

  protected readonly currentInstruction = computed(() => {
    const step = this.currentStep();
    const base = Math.max(1, this.recipeService.cookingModeRecipe()?.servings ?? 1);
    return step ? scaleStepText(step.instruction, this.servings() / base) : '';
  });

  protected readonly progressPercentage = computed<number>(() => {
    const r = this.recipeService.cookingModeRecipe();
    if (!r || r.steps.length === 0) return 0;
    return ((this.currentStepIndex() + 1) / r.steps.length) * 100;
  });

  protected nextStep(): void {
    const r = this.recipeService.cookingModeRecipe();
    if (!r) return;
    if (this.currentStepIndex() < r.steps.length - 1) {
      this.currentStepIndex.update((i) => i + 1);
    }
  }

  protected previousStep(): void {
    if (this.currentStepIndex() > 0) {
      this.currentStepIndex.update((i) => i - 1);
    }
  }

  protected finishCooking(): void {
    this.resetTimer();
    this.finished.set(true);
  }

  protected finish(): void {
    this.backToFirstStep();
    this.recipeService.exitCookingMode();
  }

  /** L'écran de fin est un <dialog> : son Échap passe par sa propre fermeture. */
  protected quitOnEscape(event: Event): void {
    if (event.target instanceof Element && event.target.closest('dialog') !== null) return;
    this.finish();
  }

  protected restart(): void {
    this.backToFirstStep();
    // ModalDialog rend le focus à son ouvreur en se détruisant : le titre doit passer après.
    afterNextRender(() => this.stepHeading()?.nativeElement.focus(), { injector: this.injector });
  }

  private backToFirstStep(): void {
    this.finished.set(false);
    this.currentStepIndex.set(0);
    this.resetTimer();
  }

  protected toggleTimer(): void {
    if (this.isTimerRunning()) {
      if (this.timerInterval) clearInterval(this.timerInterval);
      this.isTimerRunning.set(false);
    } else {
      this.isTimerRunning.set(true);
      this.timerInterval = setInterval(() => {
        this.timerSeconds.update((s) => s + 1);
      }, 1000);
    }
  }

  protected resetTimer(): void {
    if (this.timerInterval) clearInterval(this.timerInterval);
    this.isTimerRunning.set(false);
    this.timerSeconds.set(0);
  }

  protected formatTimer(totalSecs: number): string {
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
}
