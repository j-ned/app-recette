import { Component, ElementRef, afterRenderEffect, input, viewChild } from '@angular/core';

@Component({
  selector: 'app-auth-card',
  host: { class: 'block px-4 pt-28 pb-20' },
  template: `
    <section
      class="mx-auto max-w-md space-y-6 rounded-xl border border-zinc-800 bg-zinc-950/80 p-6 sm:p-8"
    >
      <h1
        #title
        tabindex="-1"
        class="text-3xl font-black tracking-tight text-white focus:outline-none"
      >
        {{ heading() }}
      </h1>
      <ng-content />
    </section>
  `,
})
export class AuthCard {
  readonly heading = input.required<string>();
  private readonly title = viewChild.required<ElementRef<HTMLHeadingElement>>('title');

  private readonly focusTitleOnHeadingChange = afterRenderEffect(() => {
    this.heading();
    this.title().nativeElement.focus();
  });
}
