import { Component, inject, signal } from '@angular/core';
import type { CreateGroupInput } from '../../../core/models/group.model';
import { FocusOnArrival } from '../../account/ui/focus-on-arrival';
import { GroupsFacade } from '../groups.facade';
import { GroupFormDialog } from './group-form-dialog';
import { GroupList } from './group-list';

@Component({
  selector: 'app-groups-page',
  imports: [FocusOnArrival, GroupFormDialog, GroupList],
  providers: [GroupsFacade],
  host: { class: 'block px-4 pt-28 pb-20 sm:px-8' },
  template: `
    <section aria-labelledby="groups-title" class="mx-auto max-w-4xl space-y-6">
      <div class="flex flex-wrap items-center justify-between gap-4">
        <h1
          id="groups-title"
          appFocusOnArrival
          class="text-3xl font-black tracking-tight text-white focus:outline-none sm:text-4xl"
        >
          Mes groupes
        </h1>
        <button
          type="button"
          (click)="creationOpen.set(true)"
          class="cursor-pointer rounded-lg bg-red-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Créer un groupe
        </button>
      </div>
      <p role="status" class="text-sm text-zinc-300">{{ groups.summary() }}</p>
      @if (groups.readFailed()) {
        <p
          role="alert"
          class="rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm text-red-100"
        >
          La liste de vos groupes n’a pas pu être chargée.
        </p>
        <button
          type="button"
          (click)="groups.retry()"
          class="cursor-pointer rounded-md bg-zinc-800 px-4 py-2 text-sm font-semibold text-zinc-200 hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Réessayer
        </button>
      } @else if (groups.loaded()) {
        @let cards = groups.cards();
        @if (cards.length === 0) {
          <p class="text-zinc-300">Pour rejoindre un groupe, ouvrez le lien d’invitation reçu.</p>
        } @else {
          <app-group-list [cards]="cards" />
        }
      }
    </section>
    @if (creationOpen()) {
      <app-group-form-dialog (confirmed)="create($event)" (dismissed)="creationOpen.set(false)" />
    }
  `,
})
export default class GroupsPage {
  protected readonly groups = inject(GroupsFacade);
  protected readonly creationOpen = signal(false);

  // La modale quitte le top layer avant l'envoi : le toast qui suit reste visible et annoncé.
  protected create(input: CreateGroupInput): void {
    this.creationOpen.set(false);
    void this.groups.create(input);
  }
}
