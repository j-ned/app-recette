import { Component, ElementRef, effect, inject, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { SessionStore } from '../../auth/session.store';
import { AdminAccountsFacade } from '../admin-accounts.facade';
import { AccountSearch } from './account-search';
import { AccountsPagination } from './accounts-pagination';
import { AccountsTable } from './accounts-table';

@Component({
  selector: 'app-admin-page',
  imports: [AccountSearch, AccountsTable, AccountsPagination],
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
        />
        <app-accounts-pagination
          [page]="accounts.page()"
          [pageCount]="accounts.pageCount()"
          (pageRequested)="goTo($event)"
        />
      }
    </section>
  `,
})
export default class AdminPage {
  protected readonly accounts = inject(AdminAccountsFacade);
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  private readonly accountsHeading = viewChild.required<ElementRef<HTMLElement>>('accountsHeading');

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

  private focusAccounts(): void {
    this.accountsHeading().nativeElement.focus();
  }
}
