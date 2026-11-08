import { Component, computed, input } from '@angular/core';
import { qrModules } from '../domain/totp-uri';

/** Marge claire autour du code, exigée par les lecteurs pour le repérer. */
const QUIET_ZONE = 4;

@Component({
  selector: 'app-totp-qr-code',
  host: { class: 'block' },
  template: `
    <svg
      role="img"
      aria-label="QR code à scanner avec votre application d’authentification"
      [attr.viewBox]="viewBox()"
      shape-rendering="crispEdges"
      class="size-48 rounded-md"
    >
      <rect [attr.width]="side()" [attr.height]="side()" class="fill-white" />
      <path [attr.d]="darkModules()" class="fill-zinc-950" />
    </svg>
  `,
})
export class TotpQrCode {
  readonly uri = input.required<string>();

  private readonly modules = computed(() => qrModules(this.uri()));
  protected readonly side = computed(() => this.modules().length + 2 * QUIET_ZONE);
  protected readonly viewBox = computed(() => `0 0 ${String(this.side())} ${String(this.side())}`);
  protected readonly darkModules = computed(() =>
    this.modules()
      .flatMap((row, y) =>
        row.flatMap((dark, x) =>
          dark ? [`M${String(x + QUIET_ZONE)} ${String(y + QUIET_ZONE)}h1v1h-1z`] : [],
        ),
      )
      .join(''),
  );
}
