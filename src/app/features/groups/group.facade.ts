import { Injectable, PendingTasks, computed, inject, signal } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom, map } from 'rxjs';
import { ConfirmationFacade } from '../../core/dialogs/confirmation.facade';
import { toAppError } from '../../core/http/http-problem';
import { NotificationStore } from '../../core/notifications/notification-store';
import { leaveRequest, memberRemovalRequest } from './domain/group-confirmations';
import { type MemberRow, toGroupView } from './domain/group-view';
import { GroupsGateway } from './domain/groups.gateway';
import {
  GROUP_NOTICES,
  groupFailureNotice,
  leftNotice,
  memberRemovedNotice,
} from './group-notices';

const isNotFound = (cause: unknown): boolean => toAppError(cause).kind === 'not-found';

@Injectable()
export class GroupFacade {
  private readonly gateway = inject(GroupsGateway);
  private readonly notifications = inject(NotificationStore);
  private readonly confirmations = inject(ConfirmationFacade);
  private readonly router = inject(Router);
  private readonly pendingTasks = inject(PendingTasks);

  private readonly id = toSignal(
    inject(ActivatedRoute).paramMap.pipe(map((params) => params.get('id') ?? '')),
    { requireSync: true },
  );
  private readonly group = rxResource({
    params: () => this.id(),
    stream: ({ params }) => this.gateway.get(params),
  });
  private readonly acting = signal(false);

  readonly view = computed(() => (this.group.hasValue() ? toGroupView(this.group.value()) : null));
  readonly notFound = computed(() => {
    const error = this.group.error();
    return error !== undefined && isNotFound(error);
  });
  readonly readFailed = computed(() => this.group.error() !== undefined && !this.notFound());

  retry(): void {
    this.group.reload();
  }

  async leave(): Promise<void> {
    if (!this.group.hasValue()) return;
    const detail = this.group.value();
    await this.exclusively(async () => {
      if (!(await this.confirmations.ask(leaveRequest(detail)))) return;
      await this.whilePending(async () => {
        try {
          const left = await firstValueFrom(this.gateway.leave(detail.id));
          this.notifications.notify(leftNotice(detail.name, left));
        } catch (cause) {
          if (!isNotFound(cause)) {
            this.notifications.notify(groupFailureNotice(cause));
            return;
          }
          this.notifications.notify(GROUP_NOTICES.groupGone);
        }
        await this.router.navigateByUrl('/groupes');
      });
    });
  }

  /** Rend `true` quand la liste des membres a été relue. */
  async removeMember(row: MemberRow): Promise<boolean> {
    const id = this.id();
    let reread = false;
    await this.exclusively(async () => {
      if (!(await this.confirmations.ask(memberRemovalRequest(row.name)))) return;
      await this.whilePending(async () => {
        try {
          await firstValueFrom(this.gateway.removeMember(id, row.id), { defaultValue: undefined });
          this.notifications.notify(memberRemovedNotice(row.name));
        } catch (cause) {
          if (!isNotFound(cause)) {
            this.notifications.notify(groupFailureNotice(cause));
            return;
          }
          this.notifications.notify(GROUP_NOTICES.memberGone);
        }
        reread = await this.reread(id);
      });
    });
    return reread;
  }

  // Une relecture en échec bascule la page dans l'état d'erreur de lecture (ou introuvable).
  private async reread(id: string): Promise<boolean> {
    try {
      this.group.set(await firstValueFrom(this.gateway.get(id)));
      return true;
    } catch {
      this.group.reload();
      return false;
    }
  }

  // Confirmation comprise, une action en cours ignore les suivantes.
  private async exclusively(action: () => Promise<void>): Promise<void> {
    if (this.acting()) return;
    this.acting.set(true);
    try {
      await action();
    } finally {
      this.acting.set(false);
    }
  }

  // Ouverte après la confirmation : l'attente d'une réponse humaine ne rend pas l'application instable.
  private async whilePending(work: () => Promise<void>): Promise<void> {
    const release = this.pendingTasks.add();
    try {
      await work();
    } finally {
      release();
    }
  }
}
