import { Injectable, computed, inject, linkedSignal, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { type Observable, firstValueFrom, map } from 'rxjs';
import { ConfirmationFacade } from '../../core/dialogs/confirmation.facade';
import type { ConfirmationRequest } from '../../core/dialogs/confirmation-request';
import { toAppError } from '../../core/http/http-problem';
import type { AdminAccountPage, BanAccountInput } from '../../core/models/admin-account.model';
import { NotificationStore } from '../../core/notifications/notification-store';
import { SessionStore } from '../auth/session.store';
import { adminFailureNotice } from './admin-failure';
import { type AccountRow, toAccountRow } from './domain/account-row';
import {
  accountDeletionRequest,
  sessionsRevocationRequest,
  twoFactorRemovalRequest,
} from './domain/admin-confirmations';
import { type AccountsQuery, AdminAccountsGateway } from './domain/admin-accounts.gateway';

type ShownPage = Readonly<{ page: AdminAccountPage; searchedFor: string }>;

@Injectable()
export class AdminAccountsFacade {
  private readonly gateway = inject(AdminAccountsGateway);
  private readonly notifications = inject(NotificationStore);
  private readonly session = inject(SessionStore);
  private readonly confirmations = inject(ConfirmationFacade);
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
  private readonly actingOn = signal<string | null>(null);
  readonly busyAccountId = this.actingOn.asReadonly();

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

  /** Chaque action rend `true` seulement si elle a abouti : annulée, ignorée ou refusée, `false`. */
  ban(row: AccountRow, input: BanAccountInput): Promise<boolean> {
    return this.act(row, this.gateway.ban(row.id, input), `Compte de ${row.name} banni.`);
  }

  unban(row: AccountRow): Promise<boolean> {
    return this.act(row, this.gateway.unban(row.id), `Compte de ${row.name} débanni.`);
  }

  revokeSessions(row: AccountRow): Promise<boolean> {
    return this.confirmThenAct(
      row,
      sessionsRevocationRequest(row.name),
      this.gateway.revokeSessions(row.id),
      `Sessions de ${row.name} révoquées.`,
    );
  }

  removeTwoFactor(row: AccountRow): Promise<boolean> {
    return this.confirmThenAct(
      row,
      twoFactorRemovalRequest(row.name),
      this.gateway.removeTwoFactor(row.id),
      `Double authentification de ${row.name} retirée.`,
    );
  }

  deleteAccount(row: AccountRow): Promise<boolean> {
    return this.confirmThenAct(
      row,
      accountDeletionRequest(row.name),
      this.gateway.deleteAccount(row.id),
      `Compte de ${row.name} supprimé.`,
    );
  }

  private async confirmThenAct(
    row: AccountRow,
    request: ConfirmationRequest,
    command: Observable<void>,
    success: string,
  ): Promise<boolean> {
    if (this.actingOn() !== null || !(await this.confirmations.ask(request))) return false;
    return this.act(row, command, success);
  }

  private async act(row: AccountRow, command: Observable<void>, success: string): Promise<boolean> {
    if (this.actingOn() !== null) return false;
    this.actingOn.set(row.id);
    try {
      await firstValueFrom(command, { defaultValue: undefined });
      this.notifications.notify({ kind: 'success', text: success });
      this.accounts.reload();
      return true;
    } catch (cause) {
      await this.recoverFrom(cause);
      return false;
    } finally {
      this.actingOn.set(null);
    }
  }

  private async recoverFrom(cause: unknown): Promise<void> {
    this.notifications.notify(adminFailureNotice(cause));
    const error = toAppError(cause);
    if (error.kind === 'not-found' || error.kind === 'conflict') {
      this.accounts.reload();
    } else if (error.kind === 'forbidden' && error.code === undefined) {
      // Un refus sans code dit que le rôle a été retiré : la page quitte l'espace sur la session relue.
      await this.session.refresh();
    }
  }
}
