import { Component, inject, input, output } from '@angular/core';
import { outputFromObservable } from '@angular/core/rxjs-interop';
import type { UploadPurpose } from '../../../core/models/upload.model';
import { ImagePicker } from '../../../shared/ui/image-picker';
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
  readonly uploaded = outputFromObservable(this.facade.uploaded);
  readonly cleared = output();
  protected readonly available = this.facade.availability();

  protected clear(): void {
    this.facade.reset();
    this.cleared.emit();
  }
}
