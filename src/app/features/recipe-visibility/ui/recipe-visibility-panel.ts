import { Component, DOCUMENT, computed, inject, input, signal, viewChild } from '@angular/core';
import type { ElementRef } from '@angular/core';
import type { Recipe } from '../../../core/models/recipe.model';
import { RecipeVisibilityGateway } from '../domain/recipe-visibility.gateway';
import { type VisibilityAction, visibilityActions } from '../domain/visibility-actions';
import { HttpRecipeVisibilityGateway } from '../infra/http-recipe-visibility.gateway';
import { RecipeVisibilityFacade } from '../recipe-visibility.facade';
import { GroupPickerDialog } from './group-picker-dialog';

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
  imports: [GroupPickerDialog],
  providers: [
    RecipeVisibilityFacade,
    { provide: RecipeVisibilityGateway, useClass: HttpRecipeVisibilityGateway },
  ],
  host: { role: 'group', 'aria-label': 'Visibilité', class: 'block space-y-3' },
  template: `
    <p class="text-sm text-zinc-300">{{ statement() }}</p>
    <div class="flex flex-wrap gap-3">
      @if (actions().includes('publish')) {
        <button
          #publishButton
          type="button"
          (click)="publish()"
          [attr.aria-describedby]="titleId()"
          [class]="actionClass"
        >
          Rendre publique
        </button>
      }
      @if (actions().includes('reserve')) {
        <button
          type="button"
          (click)="picking.set('reserve')"
          [attr.aria-describedby]="titleId()"
          [class]="actionClass"
        >
          Réserver à un groupe
        </button>
      }
      @if (actions().includes('copy')) {
        <button
          #copyButton
          type="button"
          (click)="picking.set('copy')"
          [attr.aria-describedby]="titleId()"
          [class]="actionClass"
        >
          Copier dans un groupe
        </button>
      }
    </div>
    @switch (picking()) {
      @case ('reserve') {
        <app-group-picker-dialog
          heading="Réserver à un groupe"
          submitLabel="Réserver"
          [explanation]="null"
          (confirmed)="reserve($event)"
          (dismissed)="picking.set(null)"
        />
      }
      @case ('copy') {
        <app-group-picker-dialog
          heading="Copier dans un groupe"
          submitLabel="Copier"
          [explanation]="copyExplanation"
          (confirmed)="copy($event)"
          (dismissed)="picking.set(null)"
        />
      }
    }
  `,
})
export class RecipeVisibilityPanel {
  readonly recipe = input.required<Recipe>();
  /** Id du titre de la fiche : il décrit chaque action et reçoit le focus quand le bouton activé disparaît. */
  readonly titleId = input.required<string>();

  private readonly visibility = inject(RecipeVisibilityFacade);
  private readonly document = inject(DOCUMENT);
  private readonly publishButton = viewChild<ElementRef<HTMLButtonElement>>('publishButton');
  private readonly copyButton = viewChild<ElementRef<HTMLButtonElement>>('copyButton');

  protected readonly picking = signal<Exclude<VisibilityAction, 'publish'> | null>(null);
  protected readonly actions = computed(() => visibilityActions(this.recipe()));
  protected readonly statement = computed(() => statementOf(this.recipe().visibility));
  protected readonly copyExplanation =
    'La copie ne sera visible que des membres du groupe. La recette publique reste inchangée, avec ses commentaires, ses votes et ses favoris.';

  protected readonly actionClass =
    'cursor-pointer rounded-md bg-zinc-800 px-4 py-2 text-sm font-semibold text-zinc-200 transition-colors hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

  protected async publish(): Promise<void> {
    if (await this.visibility.publish(this.recipe())) {
      this.document.getElementById(this.titleId())?.focus();
    }
  }

  protected async reserve(groupId: string): Promise<void> {
    this.picking.set(null);
    if (await this.visibility.reserve(this.recipe(), groupId)) {
      this.publishButton()?.nativeElement.focus();
    }
  }

  protected async copy(groupId: string): Promise<void> {
    this.picking.set(null);
    if (await this.visibility.copyToGroup(this.recipe(), groupId)) {
      this.copyButton()?.nativeElement.focus();
    }
  }
}
