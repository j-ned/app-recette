import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FocusOnArrival } from '../../account/ui/focus-on-arrival';
import { GroupsGateway } from '../domain/groups.gateway';
import { InvitationFacade } from '../invitation.facade';
import { HttpGroupsGateway } from '../infra/http-groups.gateway';
import { PendingInvitationStorage } from '../infra/pending-invitation.storage';
import { SECONDARY_BUTTON_CLASS } from './secondary-button';

const ALERT_CLASS =
  'rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm text-red-100 focus:outline-none';

@Component({
  selector: 'app-invitation-page',
  imports: [FocusOnArrival, RouterLink],
  providers: [
    { provide: GroupsGateway, useClass: HttpGroupsGateway },
    PendingInvitationStorage,
    InvitationFacade,
  ],
  host: { class: 'block px-4 pt-28 pb-20 sm:px-8' },
  template: `
    <section aria-labelledby="invitation-title" class="mx-auto max-w-2xl space-y-6">
      <h1
        id="invitation-title"
        appFocusOnArrival
        class="text-3xl font-black tracking-tight text-white focus:outline-none sm:text-4xl"
      >
        Invitation
      </h1>
      @let state = invitation.state();
      @if (state.kind === 'reading') {
        <p role="status" class="text-sm text-zinc-300">Lecture de l’invitation…</p>
      } @else if (state.kind === 'none') {
        <p class="text-zinc-300">
          Aucune invitation en attente : ouvrez le lien d’invitation reçu pour rejoindre un groupe.
        </p>
      } @else if (state.kind === 'member') {
        <p class="break-words text-zinc-300">
          Vous faites déjà partie de « {{ state.groupName }} ».
        </p>
        <a [routerLink]="state.link" [class]="linkClass">Voir le groupe</a>
      } @else if (state.kind === 'invited' || state.kind === 'joining') {
        <h2 class="text-xl font-bold break-words text-white">
          Rejoindre « {{ state.groupName }} » ?
        </h2>
        <p class="text-sm text-zinc-400">{{ state.membersLabel }}</p>
        <div class="flex flex-wrap gap-3">
          <button
            type="button"
            (click)="join()"
            [attr.aria-busy]="state.kind === 'joining'"
            class="cursor-pointer rounded-lg bg-red-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Rejoindre le groupe
          </button>
          <button type="button" (click)="later()" [class]="secondaryClass">Plus tard</button>
        </div>
      } @else {
        <p role="alert" appFocusOnArrival [class]="alertClass">{{ state.message }}</p>
        @if (state.kind === 'failed') {
          <button type="button" (click)="invitation.retry()" [class]="secondaryClass">
            Réessayer
          </button>
        }
      }
    </section>
  `,
})
export default class InvitationPage {
  protected readonly invitation = inject(InvitationFacade);
  protected readonly secondaryClass = SECONDARY_BUTTON_CLASS;
  protected readonly alertClass = ALERT_CLASS;
  protected readonly linkClass = `inline-block ${SECONDARY_BUTTON_CLASS}`;

  protected join(): void {
    void this.invitation.join();
  }

  protected later(): void {
    void this.invitation.later();
  }
}
