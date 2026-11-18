import { Component, Injector, afterNextRender, inject, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FocusOnArrival } from '../../account/ui/focus-on-arrival';
import { ConversationsFacade } from '../conversations.facade';
import { leaveMessagesWhenSignedOut } from '../leave-when-signed-out';
import { ConversationList } from './conversation-list';
import { SECONDARY_BUTTON_CLASS } from './secondary-button';

@Component({
  selector: 'app-conversations-page',
  imports: [FocusOnArrival, ConversationList, RouterLink],
  providers: [ConversationsFacade],
  host: { class: 'block px-4 pt-28 pb-20 sm:px-8' },
  template: `
    <section aria-labelledby="conversations-title" class="mx-auto max-w-3xl space-y-6">
      <h1
        id="conversations-title"
        appFocusOnArrival
        class="text-3xl font-black tracking-tight text-white focus:outline-none sm:text-4xl"
      >
        Messages
      </h1>
      <p class="text-sm text-zinc-300">
        Vos messages sont privés : seuls vous et votre correspondant pouvez les lire. Ils sont
        conservés un an puis effacés automatiquement, et supprimés avec votre compte.
        L’administration du site n’y a pas accès depuis l’application. Ils ne sont pas chiffrés de
        bout en bout : la personne qui exploite le site peut techniquement y accéder en base.
      </p>
      <p role="status" class="text-sm text-zinc-300">
        @if (conversations.state() === 'loading') {
          Chargement des conversations…
        }
      </p>
      @switch (conversations.state()) {
        @case ('failed') {
          <p
            role="alert"
            class="rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm text-red-100"
          >
            Vos conversations n’ont pas pu être chargées.
          </p>
          <button type="button" (click)="conversations.retry()" [class]="secondaryClass">
            Réessayer
          </button>
        }
        @case ('empty') {
          <p class="text-zinc-300">
            Vous n’avez encore aucune conversation. Écrivez à un membre depuis la page d’un de vos
            groupes.
          </p>
          <a routerLink="/groupes" class="inline-block" [class]="secondaryClass">Mes groupes</a>
        }
        @case ('ready') {
          <app-conversation-list [rows]="conversations.rows()" />
          @if (conversations.hasMore()) {
            <button type="button" (click)="more()" [class]="secondaryClass">
              Afficher plus de conversations
            </button>
          }
        }
      }
    </section>
  `,
})
export default class ConversationsPage {
  private readonly leaveWhenSignedOut = leaveMessagesWhenSignedOut();
  protected readonly conversations = inject(ConversationsFacade);
  protected readonly secondaryClass = SECONDARY_BUTTON_CLASS;

  private readonly list = viewChild(ConversationList);
  private readonly injector = inject(Injector);

  protected async more(): Promise<void> {
    const firstAdded = this.conversations.rows().length;
    if (!(await this.conversations.loadMore())) return;
    afterNextRender(() => this.list()?.focusRow(firstAdded), { injector: this.injector });
  }
}
