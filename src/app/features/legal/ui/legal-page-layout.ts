import { Component, ElementRef, afterNextRender, input, viewChild } from '@angular/core';

/** Mise en page commune des pages légales : un titre de niveau 1 et un texte lisible. */
@Component({
  selector: 'app-legal-page-layout',
  host: { class: 'block px-4 pt-28 pb-16 md:px-12' },
  template: `
    <article
      class="mx-auto max-w-3xl space-y-6 text-zinc-300 leading-relaxed [&_h2]:pt-4 [&_h2]:text-xl [&_h2]:font-bold [&_h2]:text-white [&_ul]:list-disc [&_ul]:space-y-1 [&_ul]:pl-6 [&_a]:text-white [&_a]:underline [&_a]:underline-offset-2"
    >
      <header class="space-y-2">
        <h1 #title tabindex="-1" class="text-3xl font-black text-white focus:outline-none">
          {{ heading() }}
        </h1>
        <p class="text-sm text-zinc-400">Dernière mise à jour : {{ updatedOn() }}</p>
      </header>
      <ng-content />
    </article>
  `,
})
export class LegalPageLayout {
  readonly heading = input.required<string>();
  readonly updatedOn = input.required<string>();
  private readonly title = viewChild.required<ElementRef<HTMLHeadingElement>>('title');

  constructor() {
    afterNextRender(() => {
      this.title().nativeElement.focus();
    });
  }
}
