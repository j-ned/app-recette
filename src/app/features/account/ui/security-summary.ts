import { Component, computed, inject } from '@angular/core';
import { AccountSecurityFacade } from '../account-security.facade';
import { Icon } from '../../../shared/ui/icon/icon';
import type { IconName } from '../../../shared/ui/icon/icon-sprite.generated';

type Tone = 'good' | 'warning' | 'neutral';

const DOT_CLASS: Readonly<Record<Tone, string>> = {
  good: 'bg-emerald-400',
  warning: 'bg-amber-400',
  neutral: 'bg-zinc-400',
};

const ICONS = {
  password: 'lock',
  twoFactor: 'device-mobile',
  google: 'link',
  devices: 'monitor',
} as const satisfies Record<string, IconName>;

@Component({
  selector: 'app-security-summary',
  imports: [Icon],
  host: { class: 'block' },
  template: `
    <h3
      id="security-summary-title"
      class="mb-3 text-xs font-bold tracking-wider text-zinc-400 uppercase"
    >
      État de la sécurité
    </h3>
    <ul aria-labelledby="security-summary-title" class="grid grid-cols-2 gap-3 lg:grid-cols-4">
      @for (item of items(); track item.label) {
        <li class="rounded-2xl border border-white/10 bg-zinc-900/60 p-4">
          <app-icon [name]="item.icon" class="size-5 text-zinc-400" />
          <p class="mt-3 text-xs font-medium text-zinc-400">
            {{ item.label }}<span class="sr-only"> : </span>
          </p>
          <p class="mt-1 flex items-center gap-2 text-sm font-semibold text-white">
            <span aria-hidden="true" class="size-2 shrink-0 rounded-full" [class]="item.dot"></span
            >{{ item.status }}
          </p>
        </li>
      }
    </ul>
  `,
})
export class SecuritySummary {
  private readonly security = inject(AccountSecurityFacade);

  protected readonly items = computed(() => {
    const hasPassword = this.security.hasPassword();
    const twoFactor = this.security.twoFactorEnabled();
    const google = this.security.isLinkedToGoogle();
    const devices = this.security.devicesLoaded()
      ? String(this.security.deviceSessions().length)
      : 'indisponible';
    return [
      {
        label: 'Mot de passe',
        status: hasPassword ? 'défini' : 'non défini',
        dot: DOT_CLASS[hasPassword ? 'good' : 'warning'],
        icon: ICONS.password,
      },
      {
        label: 'Double authentification',
        status: twoFactor ? 'activée' : 'désactivée',
        dot: DOT_CLASS[twoFactor ? 'good' : 'warning'],
        icon: ICONS.twoFactor,
      },
      {
        label: 'Google',
        status: google ? 'lié' : 'non lié',
        dot: DOT_CLASS.neutral,
        icon: ICONS.google,
      },
      {
        label: 'Appareils connectés',
        status: devices,
        dot: DOT_CLASS.neutral,
        icon: ICONS.devices,
      },
    ];
  });
}
