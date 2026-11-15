import { Component, DOCUMENT, computed, inject, input, signal, viewChild } from '@angular/core';
import type { ElementRef } from '@angular/core';
import type { Recipe } from '../../../core/models/recipe.model';
import { RecipeVisibilityGateway } from '../domain/recipe-visibility.gateway';
import { HttpRecipeVisibilityGateway } from '../infra/http-recipe-visibility.gateway';
import { RecipeVisibilityFacade } from '../recipe-visibility.facade';
import { ReserveDialog } from './reserve-dialog';

const statementOf = (visibility: Recipe['visibility']): string => {
  switch (visibility.kind) {
    case 'private':
      return 'Privée : vous seul la voyez';
    case 'group':
      return `Visible des membres de «\u00a0${visibility.groupName}\u00a0»`;
    case 'public':
      return 'Visible de tous';
  }
};

@Component({
  selector: 'app-recipe-visibility-panel',
  imports: [ReserveDialog],
  providers: [
    RecipeVisibilityFacade,
    { provide: RecipeVisibilityGateway, useClass: HttpRecipeVisibilityGateway },
  ],
  host: { role: 'group', 'aria-label': 'Visibilité', class: 'block space-y-3' },
  template: `
    <p class="text-sm text-zinc-300">{{ statement() }}</p>
    <div class="flex flex-wrap gap-3">
      <button
        #publishButton
        type="button"
        (click)="publish()"
        [attr.aria-describedby]="titleId()"
        [class]="actionClass"
      >
        Rendre publique
      </button>
      @if (recipe().visibility.kind === 'private') {
        <button
          type="button"
          (click)="reserving.set(true)"
          [attr.aria-describedby]="titleId()"
          [class]="actionClass"
        >
          Réserver à un groupe
        </button>
      }
    </div>
    @if (reserving()) {
      <app-reserve-dialog (confirmed)="reserve($event)" (dismissed)="reserving.set(false)" />
    }
  `,
})
export class RecipeVisibilityPanel {
  readonly recipe = input.required<Recipe>();
  /** Id du titre de la fiche : il décrit chaque action et reçoit le focus quand le panneau disparaît. */
  readonly titleId = input.required<string>();

  private readonly visibility = inject(RecipeVisibilityFacade);
  private readonly document = inject(DOCUMENT);
  private readonly publishButton =
    viewChild.required<ElementRef<HTMLButtonElement>>('publishButton');

  protected readonly reserving = signal(false);
  protected readonly statement = computed(() => statementOf(this.recipe().visibility));

  protected readonly actionClass =
    'cursor-pointer rounded-md bg-zinc-800 px-4 py-2 text-sm font-semibold text-zinc-200 transition-colors hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

  protected async publish(): Promise<void> {
    if (await this.visibility.publish(this.recipe())) {
      this.document.getElementById(this.titleId())?.focus();
    }
  }

  protected async reserve(groupId: string): Promise<void> {
    this.reserving.set(false);
    if (await this.visibility.reserve(this.recipe(), groupId)) {
      this.publishButton().nativeElement.focus();
    }
  }
}
