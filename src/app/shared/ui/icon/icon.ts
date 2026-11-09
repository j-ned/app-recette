import { Component, computed, input } from '@angular/core';
import { ICON_SPRITE_URL, type IconName } from './icon-sprite.generated';

@Component({
  selector: 'app-icon',
  template: `
    <svg
      viewBox="0 0 256 256"
      fill="currentColor"
      focusable="false"
      [attr.role]="named() ? 'img' : null"
      [attr.aria-label]="named() ? label() : null"
      [attr.aria-hidden]="named() ? null : 'true'"
    >
      <use [attr.href]="href()" />
    </svg>
  `,
  // Bloc comme le svg du preflight Tailwind ; en couche « components » pour que size-5, hidden… gagnent.
  styles: `
    @layer components {
      :host {
        display: block;
        flex-shrink: 0;
        width: 1em;
        height: 1em;
      }

      svg {
        width: 100%;
        height: 100%;
      }
    }
  `,
})
export class Icon {
  readonly name = input.required<IconName>();
  readonly label = input<string>();

  protected readonly named = computed(() => (this.label() ?? '') !== '');
  protected readonly href = computed(() => `${ICON_SPRITE_URL}#${this.name()}`);
}
