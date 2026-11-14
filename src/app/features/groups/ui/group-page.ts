import { Component, Injector, afterNextRender, inject, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FocusOnArrival } from '../../account/ui/focus-on-arrival';
import type { MemberRow } from '../domain/group-view';
import { GroupFacade } from '../group.facade';
import { GroupActions } from './group-actions';
import { GroupMembers } from './group-members';

const TITLE_CLASS =
  'text-3xl font-black tracking-tight break-words text-white focus:outline-none sm:text-4xl';
const SECONDARY_CLASS =
  'inline-block cursor-pointer rounded-md bg-zinc-800 px-4 py-2 text-sm font-semibold text-zinc-200 hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

@Component({
  selector: 'app-group-page',
  imports: [FocusOnArrival, GroupActions, GroupMembers, RouterLink],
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
        <app-group-members
          [heading]="view.membersHeading"
          [members]="view.members"
          (removeRequested)="remove($event)"
        />
        <app-group-actions (leaveRequested)="leave()" />
      </section>
    }
  `,
})
export default class GroupPage {
  protected readonly group = inject(GroupFacade);
  protected readonly titleClass = TITLE_CLASS;
  protected readonly secondaryClass = SECONDARY_CLASS;
  private readonly injector = inject(Injector);
  private readonly members = viewChild(GroupMembers);

  protected leave(): void {
    void this.group.leave();
  }

  protected async remove(row: MemberRow): Promise<void> {
    if (!(await this.group.removeMember(row))) return;
    afterNextRender(() => this.members()?.focusHeading(), { injector: this.injector });
  }
}
