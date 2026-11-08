import { Directive, ElementRef, afterNextRender, inject } from '@angular/core';

@Directive({
  selector: '[appFocusOnArrival]',
  host: { tabindex: '-1' },
})
export class FocusOnArrival {
  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef);
    afterNextRender(() => {
      host.nativeElement.focus({ preventScroll: true });
    });
  }
}
