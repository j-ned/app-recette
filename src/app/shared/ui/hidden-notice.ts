import { Component, computed, input } from '@angular/core';
import { Icon } from './icon/icon';

const VARIANT_CLASSES = {
  badge: 'inline-block px-2 py-0.5 text-[10px] font-bold',
  banner: 'flex items-start gap-2 px-3 py-2 text-sm',
} as const;

@Component({
  selector: 'app-hidden-notice',
  imports: [Icon],
  host: {
    class: 'rounded bg-amber-950 text-amber-300',
    '[class]': 'variantClass()',
    '[attr.role]': "variant() === 'banner' ? 'note' : null",
  },
  template: `
    @if (variant() === 'banner') {
      <app-icon name="warning-fill" class="mt-0.5 size-4" />
      <span>
        <span class="block font-bold">Masqué par la modération</span>
        @if (forAuthor()) {
          <span class="block">Seuls vous et l’administration le voyez.</span>
        }
      </span>
    } @else {
      Masqué<span class="sr-only"> par la modération</span>
    }
  `,
})
export class HiddenNotice {
  readonly variant = input.required<keyof typeof VARIANT_CLASSES>();
  readonly forAuthor = input(false);

  protected readonly variantClass = computed(() => VARIANT_CLASSES[this.variant()]);
}
