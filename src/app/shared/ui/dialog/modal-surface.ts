import {
  DOCUMENT,
  DestroyRef,
  Directive,
  ElementRef,
  afterNextRender,
  inject,
  input,
} from '@angular/core';
import { FOCUSABLE } from './modal-dialog';

/**
 * Surface modale hors top layer, pour un écran qui doit laisser les toasts au premier plan
 * (ADR-0014) : elle s'annonce comme dialogue, prend le focus, le garde et le rend à l'ouvreur.
 * Le fond n'est pas inerte : c'est `dialog[appModalDialog]` qui le garantit.
 */
@Directive({
  selector: '[appModalSurface]',
  host: {
    role: 'dialog',
    'aria-modal': 'true',
    '(keydown)': 'keepTabInside($event)',
  },
})
export class ModalSurface {
  readonly initialFocus = input.required<HTMLElement>();

  private readonly surface = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly opener = inject(DOCUMENT).activeElement;

  constructor() {
    afterNextRender(() => {
      this.initialFocus().focus({ preventScroll: true });
    });
    inject(DestroyRef).onDestroy(() => {
      if (this.opener instanceof HTMLElement && this.opener.isConnected) this.opener.focus();
    });
  }

  protected keepTabInside(event: KeyboardEvent): void {
    if (event.key !== 'Tab' || event.defaultPrevented) return;
    // Un <dialog> ouvert depuis la surface boucle déjà son propre Tab.
    if (event.target instanceof Element && event.target.closest('dialog') !== null) return;
    const focusables = [...this.surface.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = focusables.at(0);
    const last = focusables.at(-1);
    if (first === undefined || last === undefined) return;
    const [edge, wrapTo] = event.shiftKey ? [first, last] : [last, first];
    if (this.surface.ownerDocument.activeElement !== edge) return;
    event.preventDefault();
    wrapTo.focus();
  }
}
