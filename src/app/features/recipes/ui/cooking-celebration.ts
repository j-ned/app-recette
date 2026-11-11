import { Component, input, output } from '@angular/core';
import { Recipe } from '../../../core/models/recipe.model';
import { ModalDialog } from '../../../shared/ui/dialog/modal-dialog';

@Component({
  selector: 'app-cooking-celebration',
  imports: [ModalDialog],
  template: `
    <dialog
      appModalDialog
      aria-modal="true"
      aria-labelledby="celebration-title"
      aria-describedby="celebration-recipe"
      [initialFocus]="finishButton"
      [closeOnBackdrop]="false"
      (dismissed)="finish.emit()"
      class="app-dialog m-auto w-[min(32rem,calc(100vw-2rem))] max-h-[calc(100dvh-2rem)] border-0 bg-transparent p-0 text-white backdrop:bg-black/80"
    >
      <div class="overflow-hidden rounded-xl border border-zinc-800 bg-zinc-900">
        <img [src]="recipe().imageUrl" alt="" class="aspect-video w-full object-cover" />
        <div class="p-6 text-center">
          <span aria-hidden="true" class="celebration-pop inline-block text-4xl">🎉</span>
          <h2 id="celebration-title" class="mt-2 text-2xl font-black text-white">Bon appétit !</h2>
          <p id="celebration-recipe" class="mt-2 text-sm text-zinc-300">
            Vous avez terminé « {{ recipe().title }} ».
          </p>
          <div class="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <button
              #finishButton
              type="button"
              (click)="finish.emit()"
              class="cursor-pointer rounded-lg bg-white px-5 py-2.5 text-sm font-bold text-black hover:bg-zinc-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              Terminer
            </button>
            <button
              type="button"
              (click)="restart.emit()"
              class="cursor-pointer rounded-lg bg-zinc-800 px-5 py-2.5 text-sm font-semibold text-white hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              Recommencer
            </button>
          </div>
        </div>
      </div>
    </dialog>
  `,
})
export class CookingCelebration {
  readonly recipe = input.required<Pick<Recipe, 'title' | 'imageUrl'>>();
  readonly finish = output();
  readonly restart = output();
}
