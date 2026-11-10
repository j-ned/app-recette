import { Component, computed, input } from '@angular/core';
import { initialsOf } from './initials';

// Seul `https:` est rendu : une autre adresse ferait charger du contenu mixte ou un schéma actif.
const isHttpsUrl = (value: string): boolean =>
  URL.canParse(value) && new URL(value).protocol === 'https:';

@Component({
  selector: 'app-avatar',
  host: {
    class:
      'grid shrink-0 place-items-center overflow-hidden rounded-full bg-linear-to-br from-red-600 to-red-900 font-black text-white',
  },
  template: `
    @if (photo(); as src) {
      <img
        [src]="src"
        [alt]="alt()"
        [attr.aria-hidden]="alt() === '' ? 'true' : null"
        referrerpolicy="no-referrer"
        class="size-full object-cover"
      />
    } @else {
      <span aria-hidden="true">{{ initials() }}</span>
    }
  `,
})
export class Avatar {
  readonly image = input.required<string | null>();
  readonly name = input.required<string>();
  readonly alt = input.required<string>();

  protected readonly photo = computed(() => {
    const image = this.image();
    return image !== null && isHttpsUrl(image) ? image : null;
  });
  protected readonly initials = computed(() => initialsOf(this.name()));
}
