import { Component, computed, input, model } from '@angular/core';

@Component({
  selector: 'app-collapsible-card',
  host: { class: 'block' },
  template: `
    <section
      [attr.aria-labelledby]="headingId()"
      class="rounded-2xl border border-white/10 bg-zinc-900/60 p-5 sm:p-6"
    >
      <div class="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div class="min-w-0 flex-1 basis-56">
          <h3 [id]="headingId()" class="text-lg font-bold text-white">{{ heading() }}</h3>
          <p class="mt-1 text-sm text-zinc-400">{{ description() }}</p>
        </div>
        <button
          type="button"
          [attr.aria-expanded]="open()"
          [attr.aria-controls]="panelId()"
          (click)="open.set(!open())"
          class="inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-lg border border-zinc-500 px-3.5 py-2 text-sm font-semibold text-zinc-100 transition-colors hover:border-zinc-300 hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white motion-reduce:transition-none"
        >
          {{ toggleLabel() }}
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            class="size-4 transition-transform duration-200 motion-reduce:transition-none"
            [class.rotate-180]="open()"
          >
            <path d="m19.5 8.25-7.5 7.5-7.5-7.5" />
          </svg>
        </button>
      </div>
      @if (open()) {
        <div
          [id]="panelId()"
          class="mt-5 space-y-4 border-t border-white/10 pt-5 transition duration-200 ease-out motion-reduce:transition-none starting:-translate-y-1 starting:opacity-0"
        >
          <ng-content />
        </div>
      }
    </section>
  `,
})
export class CollapsibleCard {
  readonly heading = input.required<string>();
  readonly headingId = input.required<string>();
  readonly description = input.required<string>();
  readonly toggleLabel = input.required<string>();
  readonly open = model(false);

  protected readonly panelId = computed(() => `${this.headingId()}-panel`);
}
