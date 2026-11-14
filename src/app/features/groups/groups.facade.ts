import { Injectable, PendingTasks, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import type { CreateGroupInput } from '../../core/models/group.model';
import { NotificationStore } from '../../core/notifications/notification-store';
import { toGroupCard } from './domain/group-card';
import { GroupsGateway } from './domain/groups.gateway';
import { groupFailureNotice } from './group-notices';

@Injectable()
export class GroupsFacade {
  private readonly gateway = inject(GroupsGateway);
  private readonly notifications = inject(NotificationStore);
  private readonly router = inject(Router);
  private readonly pendingTasks = inject(PendingTasks);

  private readonly groups = rxResource({ stream: () => this.gateway.list() });
  private readonly creating = signal(false);

  readonly loaded = computed(() => this.groups.hasValue());
  readonly cards = computed(() =>
    this.groups.hasValue() ? this.groups.value().map(toGroupCard) : [],
  );
  readonly summary = computed(() => {
    if (!this.groups.hasValue()) return '';
    const count = this.groups.value().length;
    if (count === 0) return 'Vous ne faites partie d’aucun groupe.';
    return count === 1 ? '1 groupe' : `${String(count)} groupes`;
  });
  readonly readFailed = computed(() => this.groups.error() !== undefined);

  retry(): void {
    this.groups.reload();
  }

  async create(input: CreateGroupInput): Promise<void> {
    if (this.creating()) return;
    this.creating.set(true);
    const release = this.pendingTasks.add();
    try {
      const group = await firstValueFrom(this.gateway.create(input));
      this.notifications.notify({ kind: 'success', text: `Groupe « ${group.name} » créé.` });
      void this.router.navigate(['/groupes', group.id]);
    } catch (cause) {
      this.notifications.notify(groupFailureNotice(cause));
    } finally {
      release();
      this.creating.set(false);
    }
  }
}
