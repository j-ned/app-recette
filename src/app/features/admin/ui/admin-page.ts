import { DOCUMENT, Component, ElementRef, effect, inject, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import type { BanAccountInput } from '../../../core/models/admin-account.model';
import { SessionStore } from '../../auth/session.store';
import { AdminAccountsFacade } from '../admin-accounts.facade';
import type { AccountRow } from '../domain/account-row';
import { AccountSearch } from './account-search';
import { AdminPagination } from './admin-pagination';
import { AccountsTable } from './accounts-table';
import { BanDialog } from './ban-dialog';
import { HiddenContentSection } from '../../moderation/ui/hidden-content-section';

@Component({
  selector: 'app-admin-page',
  imports: [AccountSearch, AccountsTable, AdminPagination, BanDialog, HiddenContentSection],
  providers: [AdminAccountsFacade],
  host: { class: 'block px-4 pt-28 pb-20 sm:px-8' },
  template: `
    <section aria-labelledby="admin-title" class="mx-auto max-w-6xl space-y-6">
      <h1 id="admin-title" class="text-3xl font-black tracking-tight text-white sm:text-4xl">
        Administration
      </h1>
      <h2
        #accountsHeading
        tabindex="-1"
        class="scroll-mt-28 text-xl font-bold text-white focus:outline-none"
      >
        Comptes
      </h2>
      <app-account-search (searched)="search($event)" />
      <p role="status" class="text-sm text-zinc-300">{{ accounts.summary() }}</p>
      @if (accounts.readFailed()) {
        <p
          role="alert"
          class="rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm text-red-100"
        >
          La liste des comptes n’a pas pu être chargée.
        </p>
        <button
          type="button"
          (click)="accounts.retry()"
          class="cursor-pointer rounded-md bg-zinc-800 px-4 py-2 text-sm font-semibold text-zinc-200 hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Réessayer
        </button>
      } @else if (accounts.loaded()) {
        <app-accounts-table
          [rows]="accounts.rows()"
          [page]="accounts.page()"
          [pageCount]="accounts.pageCount()"
          [busy]="accounts.loading()"
          [busyAccountId]="accounts.busyAccountId()"
          (banRequested)="askToBan($event)"
          (unbanRequested)="unban($event)"
          (revokeSessionsRequested)="revokeSessions($event)"
          (removeTwoFactorRequested)="removeTwoFactor($event)"
          (deleteRequested)="deleteAccount($event)"
        />
        <app-admin-pagination
          label="Pages des comptes"
          [page]="accounts.page()"
          [pageCount]="accounts.pageCount()"
          (pageRequested)="goTo($event)"
        />
      }
      <app-hidden-content-section />
    </section>
    @if (banTarget(); as target) {
      <app-ban-dialog
        [accountName]="target.name"
        (confirmed)="ban(target, $event)"
        (dismissed)="banTarget.set(null)"
      />
    }
  `,
})
export default class AdminPage {
  protected readonly accounts = inject(AdminAccountsFacade);
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);
  private readonly accountsHeading = viewChild.required<ElementRef<HTMLElement>>('accountsHeading');

  protected readonly banTarget = signal<AccountRow | null>(null);

  private readonly leaveWhenNoLongerAdmin = effect(() => {
    if (!this.session.isAdmin()) void this.router.navigate(['/']);
  });

  protected search(term: string): void {
    this.accounts.search(term);
    this.focusAccounts();
  }

  protected goTo(page: number): void {
    if (this.accounts.goTo(page)) this.focusAccounts();
  }

  protected askToBan(row: AccountRow): void {
    if (this.accounts.busyAccountId() === null) this.banTarget.set(row);
  }

  // La modale quitte le top layer avant l'envoi : le toast qui suit reste visible et annoncé.
  protected ban(row: AccountRow, input: BanAccountInput): void {
    this.banTarget.set(null);
    void this.accounts.ban(row, input);
  }

  protected unban(row: AccountRow): void {
    void this.accounts.unban(row);
  }

  protected async revokeSessions(row: AccountRow): Promise<void> {
    if (await this.accounts.revokeSessions(row)) this.focusRow(row);
  }

  protected async removeTwoFactor(row: AccountRow): Promise<void> {
    if (await this.accounts.removeTwoFactor(row)) this.focusRow(row);
  }

  protected async deleteAccount(row: AccountRow): Promise<void> {
    if (await this.accounts.deleteAccount(row)) this.focusAccounts();
  }

  private focusRow(row: AccountRow): void {
    this.document.getElementById(`account-${row.id}`)?.focus();
  }

  private focusAccounts(): void {
    this.accountsHeading().nativeElement.focus();
  }
}
