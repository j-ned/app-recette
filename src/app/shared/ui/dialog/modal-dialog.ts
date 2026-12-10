import {
  DOCUMENT,
  DestroyRef,
  Directive,
  ElementRef,
  afterNextRender,
  inject,
  input,
  output,
} from '@angular/core';

export const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

@Directive({
  selector: 'dialog[appModalDialog]',
  host: {
    '(keydown)': 'keepTabInside($event)',
    '(pointerdown)': 'notePressStart($event)',
    '(click)': 'dismissOnBackdrop($event)',
    '(close)': 'dismiss()',
  },
})
export class ModalDialog {
  readonly initialFocus = input.required<HTMLElement>();
  readonly closeOnBackdrop = input(true);
  readonly dismissed = output();

  private readonly dialog = inject<ElementRef<HTMLDialogElement>>(ElementRef).nativeElement;
  private readonly opener = inject(DOCUMENT).activeElement;
  private pressStartedOnBackdrop = false;

  constructor() {
    afterNextRender(() => {
      this.dialog.showModal();
      this.initialFocus().focus();
    });
    inject(DestroyRef).onDestroy(() => {
      if (this.opener instanceof HTMLElement && this.opener.isConnected) this.opener.focus();
    });
  }

  protected keepTabInside(event: KeyboardEvent): void {
    if (event.key !== 'Tab') return;
    const focusables = [...this.dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = focusables.at(0);
    const last = focusables.at(-1);
    if (first === undefined || last === undefined) return;
    const [edge, wrapTo] = event.shiftKey ? [first, last] : [last, first];
    if (this.dialog.ownerDocument.activeElement !== edge) return;
    event.preventDefault();
    wrapTo.focus();
  }

  // Un glisser commencé dans le panneau et relâché sur le fond émet un click sur le <dialog> : seul un appui parti du fond ferme.
  protected notePressStart(event: PointerEvent): void {
    this.pressStartedOnBackdrop = event.target === this.dialog;
  }

  protected dismissOnBackdrop(event: MouseEvent): void {
    if (this.closeOnBackdrop() && event.target === this.dialog && this.pressStartedOnBackdrop) {
      this.dismiss();
    }
  }

  protected dismiss(): void {
    if (this.dialog.isConnected) this.dismissed.emit();
  }
}
