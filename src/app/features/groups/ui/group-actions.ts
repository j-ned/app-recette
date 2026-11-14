import { Component, input, output } from '@angular/core';
import { SECONDARY_BUTTON_CLASS } from './secondary-button';

@Component({
  selector: 'app-group-actions',
  host: { class: 'flex flex-wrap gap-3' },
  template: `
    @if (isOwner()) {
      <button type="button" (click)="editRequested.emit()" [class]="actionClass">Modifier</button>
      <button type="button" (click)="deleteRequested.emit()" [class]="actionClass">
        Supprimer le groupe
      </button>
    }
    <button type="button" (click)="leaveRequested.emit()" [class]="actionClass">
      Quitter le groupe
    </button>
  `,
})
export class GroupActions {
  readonly isOwner = input.required<boolean>();
  readonly editRequested = output();
  readonly deleteRequested = output();
  readonly leaveRequested = output();

  protected readonly actionClass = SECONDARY_BUTTON_CLASS;
}
