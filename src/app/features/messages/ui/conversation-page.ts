import { Component, Injector, afterNextRender, inject, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { SendMessageInput } from '../../../core/models/message.model';
import type { SendOutcome } from '../domain/send-outcome';
import { FocusOnArrival } from '../../account/ui/focus-on-arrival';
import { ConversationFacade } from '../conversation.facade';
import { leaveMessagesWhenSignedOut } from '../leave-when-signed-out';
import { MessageComposer } from './message-composer';
import { MessageThread } from './message-thread';
import { PrivacyNotice } from './privacy-notice';
import { ReadOnlyNotice } from './read-only-notice';
import { SECONDARY_BUTTON_CLASS } from './secondary-button';

const TITLE_CLASS =
  'text-3xl font-black tracking-tight break-words text-white focus:outline-none sm:text-4xl';

@Component({
  selector: 'app-conversation-page',
  imports: [
    FocusOnArrival,
    MessageComposer,
    MessageThread,
    PrivacyNotice,
    ReadOnlyNotice,
    RouterLink,
  ],
  providers: [ConversationFacade],
  host: { class: 'block px-4 pt-28 pb-20 sm:px-8' },
  template: `
    @if (conversation.notFound()) {
      <section aria-labelledby="conversation-title" class="mx-auto max-w-3xl space-y-6">
        <h1 id="conversation-title" appFocusOnArrival [class]="titleClass">
          Conversation introuvable
        </h1>
        <a routerLink="/messages" class="inline-block" [class]="secondaryClass">Mes messages</a>
      </section>
    } @else {
      <section aria-labelledby="conversation-title" class="mx-auto max-w-3xl space-y-6">
        <h1 id="conversation-title" appFocusOnArrival [class]="titleClass">
          @if (conversation.header(); as header) {
            Conversation avec {{ header.correspondentName }}
          } @else {
            Conversation
          }
        </h1>
        @if (conversation.readFailed()) {
          <p
            role="alert"
            class="rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm text-red-100"
          >
            Cette conversation n’a pas pu être chargée.
          </p>
          <button type="button" (click)="conversation.retry()" [class]="secondaryClass">
            Réessayer
          </button>
        } @else if (conversation.header(); as header) {
          @if (conversation.rows().length === 0) {
            <p class="text-zinc-300">Aucun message pour l’instant.</p>
          } @else {
            <app-message-thread
              [rows]="conversation.rows()"
              [hasOlder]="conversation.hasOlder()"
              (olderRequested)="older()"
              (recipeOpened)="conversation.openCitedRecipe($event)"
              (removeRequested)="remove($event)"
            />
          }
          @if (header.canWrite) {
            <app-privacy-notice />
            <app-message-composer [send]="send" />
          } @else {
            <app-read-only-notice [correspondentName]="header.correspondentName" />
          }
        } @else {
          <p role="status" class="text-sm text-zinc-300">Chargement de la conversation…</p>
        }
      </section>
    }
  `,
})
export default class ConversationPage {
  private readonly leaveWhenSignedOut = leaveMessagesWhenSignedOut();
  protected readonly conversation = inject(ConversationFacade);
  protected readonly titleClass = TITLE_CLASS;
  protected readonly secondaryClass = SECONDARY_BUTTON_CLASS;

  private readonly thread = viewChild(MessageThread);
  private readonly composer = viewChild(MessageComposer);
  private readonly readOnlyNotice = viewChild(ReadOnlyNotice);
  private readonly injector = inject(Injector);

  protected readonly send = async (input: SendMessageInput): Promise<SendOutcome> => {
    const outcome = await this.conversation.send(input);
    if (outcome === 'read-only') this.afterRender(() => this.readOnlyNotice()?.focus());
    return outcome;
  };

  protected async older(): Promise<void> {
    if (!(await this.conversation.loadOlder())) return;
    this.afterRender(() => this.thread()?.focusItem(0));
  }

  protected async remove(messageId: string): Promise<void> {
    const index = this.conversation.rows().findIndex(({ id }) => id === messageId);
    if (!(await this.conversation.remove(messageId))) return;
    this.afterRender(() => {
      const remaining = this.conversation.rows().length;
      if (remaining > 0) this.thread()?.focusItem(Math.min(index, remaining - 1));
      else (this.composer() ?? this.readOnlyNotice())?.focus();
    });
  }

  private afterRender(focus: () => void): void {
    afterNextRender(focus, { injector: this.injector });
  }
}
