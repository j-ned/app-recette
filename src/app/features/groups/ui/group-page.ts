import { Component, Injector, afterNextRender, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { CreateGroupInput, InvitationDuration } from '../../../core/models/group.model';
import { FocusOnArrival } from '../../account/ui/focus-on-arrival';
import type { MemberRow } from '../domain/group-view';
import { GroupFacade } from '../group.facade';
import { GroupActions } from './group-actions';
import { GroupFormDialog } from './group-form-dialog';
import { GroupMembers } from './group-members';
import { GroupRecipes } from './group-recipes';
import { InvitationPanel } from './invitation-panel';
import { SECONDARY_BUTTON_CLASS } from './secondary-button';

const TITLE_CLASS =
  'text-3xl font-black tracking-tight break-words text-white focus:outline-none sm:text-4xl';
const SECONDARY_CLASS = `inline-block ${SECONDARY_BUTTON_CLASS}`;

@Component({
  selector: 'app-group-page',
  imports: [
    FocusOnArrival,
    GroupActions,
    GroupFormDialog,
    GroupMembers,
    GroupRecipes,
    InvitationPanel,
    RouterLink,
  ],
  providers: [GroupFacade],
  host: { class: 'block px-4 pt-28 pb-20 sm:px-8' },
  template: `
    @if (group.notFound()) {
      <section aria-labelledby="group-title" class="mx-auto max-w-4xl space-y-6">
        <h1 id="group-title" appFocusOnArrival [class]="titleClass">Groupe introuvable</h1>
        <a routerLink="/groupes" [class]="secondaryClass">Mes groupes</a>
      </section>
    } @else if (group.readFailed()) {
      <section aria-labelledby="group-title" class="mx-auto max-w-4xl space-y-6">
        <h1 id="group-title" appFocusOnArrival [class]="titleClass">Groupe</h1>
        <p
          role="alert"
          class="rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm text-red-100"
        >
          Ce groupe n’a pas pu être chargé.
        </p>
        <button type="button" (click)="group.retry()" [class]="secondaryClass">Réessayer</button>
      </section>
    } @else if (group.view(); as view) {
      <section aria-labelledby="group-title" class="mx-auto max-w-4xl space-y-6">
        <h1 id="group-title" appFocusOnArrival [class]="titleClass">
          {{ view.name }}
        </h1>
        @if (view.description; as description) {
          <p class="break-words text-zinc-300">{{ description }}</p>
        }
        <app-group-recipes [groupId]="view.id" [revision]="group.recipesRevision()" />
        <app-group-members
          [heading]="view.membersHeading"
          [members]="view.members"
          (removeRequested)="remove($event)"
        />
        @if (view.isOwner) {
          <app-invitation-panel
            [status]="group.invitationStatus()"
            [link]="group.link()"
            (issueRequested)="issueLink($event)"
            (revokeRequested)="revokeLink()"
            (copyRequested)="copyLink()"
          />
        }
        <app-group-actions
          [isOwner]="view.isOwner"
          (editRequested)="editing.set(true)"
          (deleteRequested)="deleteGroup()"
          (leaveRequested)="leave()"
        />
      </section>
      @if (editing()) {
        <app-group-form-dialog
          [group]="view"
          (confirmed)="rename($event)"
          (dismissed)="editing.set(false)"
        />
      }
    }
  `,
})
export default class GroupPage {
  protected readonly group = inject(GroupFacade);
  protected readonly titleClass = TITLE_CLASS;
  protected readonly secondaryClass = SECONDARY_CLASS;
  private readonly injector = inject(Injector);
  private readonly members = viewChild(GroupMembers);
  private readonly invitations = viewChild(InvitationPanel);
  protected readonly editing = signal(false);

  protected leave(): void {
    void this.group.leave();
  }

  protected async remove(row: MemberRow): Promise<void> {
    if (!(await this.group.removeMember(row))) return;
    afterNextRender(() => this.members()?.focusHeading(), { injector: this.injector });
  }

  // La modale quitte le top layer avant l'envoi : le toast qui suit reste visible et annoncé.
  protected rename(input: CreateGroupInput): void {
    this.editing.set(false);
    void this.group.rename(input);
  }

  protected deleteGroup(): void {
    void this.group.deleteGroup();
  }

  protected issueLink(durationDays: InvitationDuration): void {
    void this.group.issueLink(durationDays);
  }

  protected async revokeLink(): Promise<void> {
    if (!(await this.group.revokeLink())) return;
    afterNextRender(() => this.invitations()?.focusHeading(), { injector: this.injector });
  }

  protected async copyLink(): Promise<void> {
    if (await this.group.copyLink()) return;
    this.invitations()?.selectLinkForManualCopy();
  }
}
