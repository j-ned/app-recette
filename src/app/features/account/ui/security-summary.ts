import { Component, computed, inject } from '@angular/core';
import { AccountSecurityFacade } from '../account-security.facade';

type Tone = 'good' | 'warning' | 'neutral';

const DOT_CLASS: Readonly<Record<Tone, string>> = {
  good: 'bg-emerald-400',
  warning: 'bg-amber-400',
  neutral: 'bg-zinc-400',
};

const ICONS = {
  password:
    'M16.5 10.5V7.5a4.5 4.5 0 1 0-9 0v3m-.75 0h10.5a2.25 2.25 0 0 1 2.25 2.25v6a2.25 2.25 0 0 1-2.25 2.25H6.75a2.25 2.25 0 0 1-2.25-2.25v-6a2.25 2.25 0 0 1 2.25-2.25Z',
  twoFactor:
    'M10.5 1.5H8.25A2.25 2.25 0 0 0 6 3.75v16.5a2.25 2.25 0 0 0 2.25 2.25h7.5A2.25 2.25 0 0 0 18 20.25V3.75a2.25 2.25 0 0 0-2.25-2.25H13.5m-3 0V3h3V1.5m-3 0h3m-3 18.75h3',
  google:
    'M13.19 8.69a4.5 4.5 0 0 1 1.24 7.24l-4.5 4.5a4.5 4.5 0 0 1-6.36-6.36l1.76-1.76m13.35-.62 1.76-1.76a4.5 4.5 0 0 0-6.36-6.36l-4.5 4.5a4.5 4.5 0 0 0 1.24 7.24',
  devices:
    'M9 17.25v1.01a2.25 2.25 0 0 1-.66 1.59L7.5 20.7h9l-.84-.85a2.25 2.25 0 0 1-.66-1.59v-1.01M21 5.25v10.5A2.25 2.25 0 0 1 18.75 18H5.25A2.25 2.25 0 0 1 3 15.75V5.25A2.25 2.25 0 0 1 5.25 3h13.5A2.25 2.25 0 0 1 21 5.25Z',
} as const;

@Component({
  selector: 'app-security-summary',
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
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.75"
            stroke-linecap="round"
            stroke-linejoin="round"
            class="size-5 text-zinc-400"
          >
            <path [attr.d]="item.icon" />
          </svg>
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
