import { Injectable, computed, inject, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { toAccountRow } from './domain/account-row';
import type { AdminAccountPage } from '../../core/models/admin-account.model';
import { type AccountsQuery, AdminAccountsGateway } from './domain/admin-accounts.gateway';

type ShownPage = Readonly<{ page: AdminAccountPage; searchedFor: string }>;

@Injectable()
export class AdminAccountsFacade {
  private readonly gateway = inject(AdminAccountsGateway);
  private readonly query = signal<AccountsQuery>({ q: '', page: 1 });

  private readonly accounts = rxResource({
    params: () => this.query(),
    stream: ({ params }) =>
      this.gateway.page(params).pipe(map((page): ShownPage => ({ page, searchedFor: params.q }))),
  });

  // Une nouvelle requête vide la valeur du resource : on garde la page affichée jusqu'à la réponse.
  private readonly shown = linkedSignal<ShownPage | undefined, ShownPage | undefined>({
    source: () => (this.accounts.hasValue() ? this.accounts.value() : undefined),
    computation: (latest, previous) => latest ?? previous?.value,
  });

  readonly loaded = computed(() => this.shown() !== undefined);
  readonly rows = computed(() => this.shown()?.page.items.map(toAccountRow) ?? []);
  readonly page = computed(() => this.shown()?.page.page ?? 1);
  readonly pageCount = computed(() => {
    const page = this.shown()?.page;
    return page === undefined ? 1 : Math.max(1, Math.ceil(page.total / page.pageSize));
  });
  readonly loading = this.accounts.isLoading;
  readonly summary = computed(() => {
    const shown = this.shown();
    if (shown === undefined || this.loading()) return '';
    const { total } = shown.page;
    if (total === 0) {
      return shown.searchedFor === ''
        ? 'Aucun compte.'
        : `Aucun compte ne correspond à « ${shown.searchedFor} ».`;
    }
    return total === 1 ? '1 compte' : `${String(total)} comptes`;
  });
  readonly readFailed = computed(() => this.accounts.error() !== undefined);

  search(q: string): void {
    this.query.set({ q: q.trim(), page: 1 });
  }

  /** `false` quand la page demandée sort des bornes : rien n'est relu. */
  goTo(page: number): boolean {
    if (page < 1 || page > this.pageCount() || page === this.query().page) return false;
    this.query.update((query) => ({ ...query, page }));
    return true;
  }

  retry(): void {
    this.accounts.reload();
  }
}
