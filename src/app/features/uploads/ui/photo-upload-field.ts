import { Component, inject, input, output, viewChild } from '@angular/core';
import { outputFromObservable } from '@angular/core/rxjs-interop';
import type { UploadPurpose } from '../../../core/models/upload.model';
import { ImagePicker } from '../../../shared/ui/image-picker';
import { uploadFailureMessage } from '../domain/upload-state';
import { ImageUploadFacade } from '../image-upload.facade';

@Component({
  selector: 'app-photo-upload-field',
  imports: [ImagePicker],
  providers: [ImageUploadFacade],
  template: `
    @let isAvailable = available();
    @if (isAvailable !== undefined) {
      <app-image-picker
        [state]="facade.state()"
        [label]="label()"
        previewAlt="Aperçu de la photo choisie"
        [available]="isAvailable"
        [unavailableMessage]="unavailableMessage()"
        (fileChosen)="facade.choose($event, purpose())"
        (cleared)="clear()"
      />
    }
  `,
})
export class PhotoUploadField {
  protected readonly facade = inject(ImageUploadFacade);

  readonly purpose = input.required<UploadPurpose>();
  readonly label = input.required<string>();
  readonly unavailableMessage = input(uploadFailureMessage({ kind: 'unavailable' }));
  readonly uploaded = outputFromObservable(this.facade.uploaded);
  readonly cleared = output();
  protected readonly available = this.facade.availability();
  private readonly picker = viewChild(ImagePicker);

  reset(): void {
    this.facade.reset();
  }

  /** Rend `false` quand aucun champ fichier n'est affiché. */
  focus(): boolean {
    return this.picker()?.focus() ?? false;
  }

  protected clear(): void {
    this.reset();
    this.cleared.emit();
  }
}
