import { Component, ElementRef, inject, input } from '@angular/core';

@Component({
  selector: 'app-read-only-notice',
  host: {
    tabindex: '-1',
    class:
      'block rounded-md border border-white/10 bg-zinc-900/60 p-4 text-sm text-zinc-300 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white',
  },
  template: `Vous ne partagez plus de groupe avec {{ correspondentName() }} : vous pouvez relire
    cette conversation, mais plus y écrire.`,
})
export class ReadOnlyNotice {
  readonly correspondentName = input.required<string>();

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  focus(): void {
    this.host.focus();
  }
}
