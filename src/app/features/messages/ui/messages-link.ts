import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../../../shared/ui/icon/icon';
import { UnreadMessagesStore } from '../unread-messages.store';

@Component({
  selector: 'app-messages-link',
  imports: [RouterLink, Icon],
  template: `
    <a
      routerLink="/messages"
      class="flex items-center gap-2 p-1 text-sm font-medium text-zinc-300 hover:text-white rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
    >
      <app-icon name="chat-circle" class="size-5" />
      <span class="sr-only sm:not-sr-only md:sr-only 2xl:not-sr-only">Messages</span>
      @if (unread.badge(); as badge) {
        <span
          aria-hidden="true"
          class="rounded-full bg-red-600 px-1.5 text-xs font-bold text-white"
          >{{ badge.text }}</span
        >
        <span class="sr-only">{{ badge.label }}</span>
      }
    </a>
  `,
})
export class MessagesLink {
  protected readonly unread = inject(UnreadMessagesStore);
}
