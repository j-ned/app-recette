import { DOCUMENT, Injectable, PendingTasks, computed, inject, signal } from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom, map } from 'rxjs';
import { ConfirmationFacade } from '../../core/dialogs/confirmation.facade';
import { toAppError } from '../../core/http/http-problem';
import type {
  CreateGroupInput,
  GroupDetail,
  InvitationDuration,
} from '../../core/models/group.model';
import { NotificationStore } from '../../core/notifications/notification-store';
import { RecipeService } from '../../core/services/recipe.service';
import {
  groupDeletionRequest,
  leaveRequest,
  linkReplacementRequest,
  linkRevocationRequest,
  memberRemovalRequest,
} from './domain/group-confirmations';
import { type MemberRow, invitationStatus, toGroupView } from './domain/group-view';
import { GroupsGateway } from './domain/groups.gateway';
import { invitationLink } from './domain/invitation-link';
import {
  GROUP_NOTICES,
  groupFailureNotice,
  leftNotice,
  memberRemovedNotice,
} from './group-notices';
import { copyText } from '../../core/browser/clipboard';

type OwnerDetail = Extract<GroupDetail, { viewerRole: 'owner' }>;

const isNotFound = (cause: unknown): boolean => toAppError(cause).kind === 'not-found';

@Injectable()
export class GroupFacade {
  private readonly gateway = inject(GroupsGateway);
  private readonly notifications = inject(NotificationStore);
  private readonly confirmations = inject(ConfirmationFacade);
  private readonly router = inject(Router);
  private readonly pendingTasks = inject(PendingTasks);
  private readonly recipeService = inject(RecipeService);
  private readonly origin = inject(DOCUMENT).location.origin;

  private readonly id = toSignal(
    inject(ActivatedRoute).paramMap.pipe(map((params) => params.get('id') ?? '')),
    { requireSync: true },
  );
  private readonly group = rxResource({
    params: () => this.id(),
    stream: ({ params }) => this.gateway.get(params),
  });
  private readonly acting = signal(false);
  // Le jeton n'existe qu'ici, le temps de la page : jamais relu, jamais persisté.
  private readonly issuedLink = signal<string | null>(null);
  private readonly membershipChanges = signal(0);

  readonly view = computed(() => (this.group.hasValue() ? toGroupView(this.group.value()) : null));
  readonly notFound = computed(() => {
    const error = this.group.error();
    return error !== undefined && isNotFound(error);
  });
  readonly readFailed = computed(() => this.group.error() !== undefined && !this.notFound());
  readonly link = this.issuedLink.asReadonly();
  readonly recipesRevision = this.membershipChanges.asReadonly();
  readonly invitationStatus = computed(() => {
    const detail = this.ownerDetail();
    return detail === null ? null : invitationStatus(detail.invitation);
  });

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
          this.recipeService.reloadCatalogue();
          this.notifications.notify(leftNotice(detail.name, left));
          await this.router.navigateByUrl('/groupes');
        } catch (cause) {
          await this.fail(cause);
        }
      });
    });
  }

  async rename(input: CreateGroupInput): Promise<void> {
    const id = this.id();
    await this.exclusively(() =>
      this.whilePending(async () => {
        try {
          this.group.set(await firstValueFrom(this.gateway.update(id, input)));
          this.notifications.notify(GROUP_NOTICES.updated);
        } catch (cause) {
          await this.fail(cause);
        }
      }),
    );
  }

  async deleteGroup(): Promise<void> {
    if (!this.group.hasValue()) return;
    const { id, name } = this.group.value();
    await this.exclusively(async () => {
      if (!(await this.confirmations.ask(groupDeletionRequest(name)))) return;
      await this.whilePending(async () => {
        try {
          await firstValueFrom(this.gateway.remove(id), { defaultValue: undefined });
          this.recipeService.reloadCatalogue();
          this.notifications.notify(GROUP_NOTICES.deleted);
          await this.router.navigateByUrl('/groupes');
        } catch (cause) {
          await this.fail(cause);
        }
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
          this.recipeService.reloadCatalogue();
          this.membershipChanges.update((count) => count + 1);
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

  async issueLink(durationDays: InvitationDuration): Promise<void> {
    const detail = this.ownerDetail();
    if (detail === null) return;
    await this.exclusively(async () => {
      if (detail.invitation !== null && !(await this.confirmations.ask(linkReplacementRequest()))) {
        return;
      }
      await this.whilePending(async () => {
        try {
          const issued = await firstValueFrom(
            this.gateway.issueInvitation(detail.id, durationDays),
          );
          this.issuedLink.set(invitationLink(this.origin, issued.token));
          this.setInvitation({ expiresAt: issued.expiresAt });
          this.notifications.notify(GROUP_NOTICES.linkIssued);
        } catch (cause) {
          await this.fail(cause);
        }
      });
    });
  }

  /** Rend `true` quand le lien a été révoqué. */
  async revokeLink(): Promise<boolean> {
    const id = this.id();
    let revoked = false;
    await this.exclusively(async () => {
      if (!(await this.confirmations.ask(linkRevocationRequest()))) return;
      await this.whilePending(async () => {
        try {
          await firstValueFrom(this.gateway.revokeInvitation(id), { defaultValue: undefined });
          this.issuedLink.set(null);
          this.setInvitation(null);
          this.notifications.notify(GROUP_NOTICES.linkRevoked);
          revoked = true;
        } catch (cause) {
          await this.fail(cause);
        }
      });
    });
    return revoked;
  }

  /** Rend `false` quand le lien n'a pas pu être copié : il reste à le copier à la main. */
  async copyLink(): Promise<boolean> {
    const link = this.issuedLink();
    if (link === null) return false;
    const copied = await copyText(link);
    if (copied) this.notifications.notify(GROUP_NOTICES.linkCopied);
    return copied;
  }

  private ownerDetail(): OwnerDetail | null {
    if (!this.group.hasValue()) return null;
    const detail = this.group.value();
    return detail.viewerRole === 'owner' ? detail : null;
  }

  private setInvitation(invitation: OwnerDetail['invitation']): void {
    const detail = this.ownerDetail();
    if (detail !== null) this.group.set({ ...detail, invitation });
  }

  // 404 : le groupe a disparu ou la personne n'en fait plus partie, la page n'a plus d'objet.
  private async fail(cause: unknown): Promise<void> {
    if (!isNotFound(cause)) {
      this.notifications.notify(groupFailureNotice(cause));
      return;
    }
    this.notifications.notify(GROUP_NOTICES.groupGone);
    await this.router.navigateByUrl('/groupes');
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
