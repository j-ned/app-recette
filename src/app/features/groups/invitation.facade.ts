import { Injectable, PendingTasks, inject, signal } from '@angular/core';
import {
  ActivatedRoute,
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationSkipped,
  Router,
} from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter, firstValueFrom, skip } from 'rxjs';
import { toAppError } from '../../core/http/http-problem';
import { NotificationStore } from '../../core/notifications/notification-store';
import { RecipeService } from '../../core/services/recipe.service';
import { SessionStore } from '../auth/session.store';
import { groupLink, membersLabel } from './domain/group-card';
import { GroupsGateway } from './domain/groups.gateway';
import { tokenFromFragment } from './domain/invitation-link';
import { GROUP_NOTICES, groupFailureNotice, joinedNotice } from './group-notices';
import { PendingInvitationStorage } from './infra/pending-invitation.storage';

type Invited = Readonly<{ groupName: string; membersLabel: string }>;

type InvitationState =
  | Readonly<{ kind: 'reading' }>
  | Readonly<{ kind: 'none' }>
  | Readonly<{ kind: 'invalid'; message: string }>
  | (Invited & Readonly<{ kind: 'invited' }>)
  | (Invited & Readonly<{ kind: 'joining' }>)
  | Readonly<{ kind: 'member'; groupName: string; link: string }>
  | Readonly<{ kind: 'refused'; message: string }>
  | Readonly<{ kind: 'failed'; message: string }>;

const isSettled = (event: unknown): boolean =>
  event instanceof NavigationEnd ||
  event instanceof NavigationCancel ||
  event instanceof NavigationError ||
  event instanceof NavigationSkipped;

@Injectable()
export class InvitationFacade {
  private readonly gateway = inject(GroupsGateway);
  private readonly storage = inject(PendingInvitationStorage);
  private readonly session = inject(SessionStore);
  private readonly notifications = inject(NotificationStore);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly pendingTasks = inject(PendingTasks);
  private readonly recipeService = inject(RecipeService);

  private readonly current = signal<InvitationState>({ kind: 'reading' });
  // Gardé en mémoire aussi : un stockage qui refuse l'écriture ne doit pas perdre le lien ouvert.
  private token: string | null = null;

  readonly state = this.current.asReadonly();

  // Un nouveau lien ouvert sur cette page ne la recrée pas : le routeur la réutilise.
  private readonly linkOpenedHere = this.route.fragment
    .pipe(
      skip(1),
      filter((fragment) => fragment !== null),
      takeUntilDestroyed(),
    )
    .subscribe((fragment) => {
      void this.whilePending(() => this.arrive(fragment));
    });

  constructor() {
    void this.whilePending(() => this.arrive(this.route.snapshot.fragment));
  }

  retry(): void {
    void this.whilePending(() => this.readPreview());
  }

  async join(): Promise<void> {
    const state = this.current();
    const token = this.token;
    if (state.kind !== 'invited' || token === null) return;
    this.current.set({ ...state, kind: 'joining' });
    await this.whilePending(async () => {
      try {
        const { groupId } = await firstValueFrom(this.gateway.accept(token));
        this.storage.clear();
        this.recipeService.reloadCatalogue();
        this.notifications.notify(joinedNotice(state.groupName));
        await this.router.navigateByUrl(groupLink(groupId));
      } catch (cause) {
        this.fail(cause);
      }
    });
  }

  async later(): Promise<void> {
    this.storage.clear();
    await this.router.navigateByUrl('/groupes');
  }

  private async arrive(fragment: string | null): Promise<void> {
    const linked = tokenFromFragment(fragment);
    if (linked !== null) this.storage.write(linked);
    this.token = linked ?? this.storage.read();
    // Naviguer pendant la navigation d'arrivée l'annulerait : on attend qu'elle aboutisse.
    if (this.router.currentNavigation() !== null) {
      await firstValueFrom(this.router.events.pipe(filter(isSettled)));
    }
    if (fragment !== null) {
      await this.router.navigate([], { relativeTo: this.route, replaceUrl: true });
    }
    if (this.token === null) {
      this.current.set({ kind: 'none' });
      return;
    }
    await this.session.whenKnown();
    if (!this.session.isAuthenticated()) {
      await this.router.navigate(['/connexion'], {
        queryParams: { returnUrl: '/invitation' },
        replaceUrl: true,
      });
      return;
    }
    await this.readPreview();
  }

  private async readPreview(): Promise<void> {
    const token = this.token;
    if (token === null) return;
    this.current.set({ kind: 'reading' });
    try {
      const preview = await firstValueFrom(this.gateway.preview(token));
      if (token !== this.token) return;
      if (preview.status === 'invited') {
        this.current.set({
          kind: 'invited',
          groupName: preview.groupName,
          membersLabel: membersLabel(preview.memberCount),
        });
        return;
      }
      this.storage.clear();
      this.current.set({
        kind: 'member',
        groupName: preview.groupName,
        link: groupLink(preview.groupId),
      });
    } catch (cause) {
      if (token === this.token) this.fail(cause);
    }
  }

  private fail(cause: unknown): void {
    const error = toAppError(cause);
    if (error.kind === 'not-found') {
      this.storage.clear();
      this.current.set({ kind: 'invalid', message: GROUP_NOTICES.invitationInvalid.text });
      return;
    }
    const { text } = groupFailureNotice(cause);
    this.current.set(
      error.kind === 'conflict'
        ? { kind: 'refused', message: text }
        : { kind: 'failed', message: text },
    );
  }

  private async whilePending(work: () => Promise<void>): Promise<void> {
    const release = this.pendingTasks.add();
    try {
      await work();
    } finally {
      release();
    }
  }
}
