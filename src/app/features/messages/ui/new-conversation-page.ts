import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { FocusOnArrival } from '../../account/ui/focus-on-arrival';
import { NewConversationFacade } from '../new-conversation.facade';
import { SECONDARY_BUTTON_CLASS } from './secondary-button';

@Component({
  selector: 'app-new-conversation-page',
  imports: [FocusOnArrival, RouterLink],
  providers: [NewConversationFacade],
  host: { class: 'block px-4 pt-28 pb-20 sm:px-8' },
  template: `
    <section aria-labelledby="new-conversation-title" class="mx-auto max-w-3xl space-y-6">
      <h1
        id="new-conversation-title"
        appFocusOnArrival
        class="text-3xl font-black tracking-tight text-white focus:outline-none sm:text-4xl"
      >
        Écrire un message
      </h1>
      @switch (opening.state()) {
        @case ('opening') {
          <p role="status" class="text-sm text-zinc-300">Ouverture de la conversation…</p>
        }
        @case ('unavailable') {
          <p class="text-zinc-300">
            Vous ne pouvez pas écrire à cette personne : vous ne partagez aucun groupe avec elle.
          </p>
          <a routerLink="/groupes" class="inline-block" [class]="secondaryClass">Mes groupes</a>
        }
        @case ('failed') {
          <p
            role="alert"
            class="rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm text-red-100"
          >
            La conversation n’a pas pu être ouverte.
          </p>
          <button type="button" (click)="opening.retry()" [class]="secondaryClass">
            Réessayer
          </button>
        }
      }
    </section>
  `,
})
export default class NewConversationPage {
  protected readonly opening = inject(NewConversationFacade);
  protected readonly secondaryClass = SECONDARY_BUTTON_CLASS;
}
