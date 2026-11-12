import { Component, input, output } from '@angular/core';
import type { AccountRow } from '../domain/account-row';
import { AccountActions } from './account-actions';

@Component({
  selector: 'app-accounts-table',
  imports: [AccountActions],
  host: {
    role: 'region',
    'aria-labelledby': 'accounts-caption',
    tabindex: '0',
    '[attr.aria-busy]': 'busy() || null',
    class:
      'relative block overflow-x-auto rounded-lg border border-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white',
  },
  template: `
    <table class="w-full min-w-[52rem] border-collapse text-left text-sm text-zinc-300">
      <caption id="accounts-caption" class="px-4 py-3 text-left text-sm text-zinc-400">
        Comptes inscrits, page
        {{
          page()
        }}
        sur
        {{
          pageCount()
        }}
      </caption>
      <thead
        class="border-b border-white/10 text-xs font-semibold tracking-wide text-zinc-400 uppercase"
      >
        <tr>
          <th scope="col" class="sticky left-0 bg-[#141414] px-4 py-3">Compte</th>
          <th scope="col" class="px-4 py-3">Inscription</th>
          <th scope="col" class="px-4 py-3">Rôle</th>
          <th scope="col" class="px-4 py-3">État</th>
          <th scope="col" class="px-4 py-3">Double authentification</th>
          <th scope="col" class="px-4 py-3">Sessions</th>
          <th scope="col" class="px-4 py-3">Actions</th>
        </tr>
      </thead>
      <tbody>
        @for (row of rows(); track row.id) {
          <tr
            [attr.aria-busy]="row.id === busyAccountId() || null"
            class="border-b border-white/5 align-top last:border-b-0"
          >
            <th
              scope="row"
              [id]="'account-' + row.id"
              tabindex="-1"
              class="sticky left-0 min-w-56 bg-[#141414] px-4 py-3 font-normal focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white"
            >
              <span class="flex flex-wrap items-center gap-2">
                <span class="font-semibold text-white">{{ row.name }}</span>
                @if (row.self) {
                  <span
                    class="rounded bg-zinc-800 px-1.5 py-0.5 text-xs font-semibold text-zinc-200"
                    >Vous</span
                  >
                }
              </span>
              <span class="block break-all text-zinc-400">{{ row.email }}</span>
            </th>
            <td class="px-4 py-3 whitespace-nowrap text-zinc-400">{{ row.joinedOn }}</td>
            <td class="px-4 py-3">
              @if (row.roleLabel === 'Administrateur') {
                <span
                  class="rounded bg-amber-950 px-1.5 py-0.5 text-xs font-semibold text-amber-300"
                  >{{ row.roleLabel }}</span
                >
              } @else {
                {{ row.roleLabel }}
              }
            </td>
            <td class="min-w-56 px-4 py-3">
              <span
                class="rounded px-1.5 py-0.5 text-xs font-semibold"
                [class]="row.banned ? 'bg-red-950 text-red-300' : 'bg-emerald-950 text-emerald-300'"
                >{{ row.statusLabel }}</span
              >
              @if (row.banDetail; as detail) {
                <p class="mt-1 text-zinc-400">{{ detail }}</p>
              }
            </td>
            <td class="px-4 py-3">{{ row.twoFactorLabel }}</td>
            <td class="px-4 py-3 whitespace-nowrap text-zinc-400">{{ row.sessionsLabel }}</td>
            <td class="px-4 py-3">
              <app-account-actions
                [row]="row"
                (banRequested)="banRequested.emit(row)"
                (unbanRequested)="unbanRequested.emit(row)"
                (revokeSessionsRequested)="revokeSessionsRequested.emit(row)"
                (removeTwoFactorRequested)="removeTwoFactorRequested.emit(row)"
                (deleteRequested)="deleteRequested.emit(row)"
              />
            </td>
          </tr>
        }
      </tbody>
    </table>
  `,
})
export class AccountsTable {
  readonly rows = input.required<readonly AccountRow[]>();
  readonly page = input.required<number>();
  readonly pageCount = input.required<number>();
  readonly busy = input(false);
  readonly busyAccountId = input<string | null>(null);
  readonly banRequested = output<AccountRow>();
  readonly unbanRequested = output<AccountRow>();
  readonly revokeSessionsRequested = output<AccountRow>();
  readonly removeTwoFactorRequested = output<AccountRow>();
  readonly deleteRequested = output<AccountRow>();
}
