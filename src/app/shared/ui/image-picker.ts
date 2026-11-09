import { Component, type ElementRef, computed, input, output, viewChild } from '@angular/core';
import { type UploadState, uploadFailureMessage } from '../../features/uploads/domain/upload-state';

@Component({
  selector: 'app-image-picker',
  host: { class: 'block space-y-2' },
  template: `
    @if (available()) {
      <label class="block text-xs font-semibold text-zinc-400">
        {{ label() }}
        <input
          #fileInput
          type="file"
          accept="image/*"
          (change)="choose($event)"
          class="mt-1 block w-full text-sm text-zinc-300 file:mr-3 file:rounded-lg file:border-0 file:bg-zinc-800 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-white file:cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        />
      </label>
      @switch (state().status) {
        @case ('preparing') {
          <p class="text-xs text-zinc-400">Préparation de la photo…</p>
        }
        @case ('uploading') {
          <div class="flex items-center gap-2">
            <progress
              max="100"
              [value]="percent()"
              [attr.aria-valuenow]="percent()"
              aria-label="Envoi de la photo"
              class="h-2 flex-1 accent-red-600"
            ></progress>
            <span class="text-xs text-zinc-300">{{ progressText() }}</span>
          </div>
        }
        @case ('ready') {
          <div class="flex items-center gap-3">
            <img
              [src]="previewUrl()"
              [alt]="previewAlt()"
              class="h-20 w-32 rounded-lg border border-zinc-700 object-cover"
            />
            <span class="text-xs text-zinc-300">{{ weight() }}</span>
            <button
              type="button"
              (click)="cleared.emit()"
              class="rounded bg-zinc-800 px-2.5 py-1 text-xs font-semibold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              Retirer la photo
            </button>
          </div>
        }
        @case ('failed') {
          <p role="alert" class="text-xs text-red-300">{{ failure() }}</p>
        }
      }
    } @else {
      <p class="text-xs text-zinc-400">{{ unavailableMessage() }}</p>
    }
  `,
})
export class ImagePicker {
  readonly state = input.required<UploadState>();
  readonly label = input.required<string>();
  readonly previewAlt = input.required<string>();
  readonly available = input(true);
  readonly unavailableMessage = input(uploadFailureMessage({ kind: 'unavailable' }));
  readonly fileChosen = output<File>();
  readonly cleared = output();

  private readonly fileInput = viewChild<ElementRef<HTMLInputElement>>('fileInput');

  protected readonly percent = computed(() => {
    const state = this.state();
    return state.status === 'uploading' ? Math.round(state.ratio * 100) : 0;
  });
  protected readonly progressText = computed(() => `Envoi : ${String(this.percent())} %`);
  protected readonly previewUrl = computed(() => {
    const state = this.state();
    return state.status === 'ready' ? state.previewUrl : '';
  });
  protected readonly weight = computed(() => {
    const state = this.state();
    return state.status === 'ready' ? `${String(Math.round(state.bytes / 1024))} Ko` : '';
  });
  protected readonly failure = computed(() => {
    const state = this.state();
    if (state.status !== 'failed') return '';
    return state.reason.kind === 'unavailable'
      ? this.unavailableMessage()
      : uploadFailureMessage(state.reason);
  });

  /** Rend `false` quand aucun champ fichier n'est affiché. */
  focus(): boolean {
    const field = this.fileInput()?.nativeElement;
    field?.focus();
    return field !== undefined;
  }

  protected choose(event: Event): void {
    if (!(event.target instanceof HTMLInputElement)) return;
    const file = event.target.files?.item(0);
    // Vidé pour qu'un même fichier choisi à nouveau redéclenche « change ».
    event.target.value = '';
    if (file) this.fileChosen.emit(file);
  }
}
