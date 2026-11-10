import { Component, ElementRef, computed, inject, input, viewChild } from '@angular/core';
import { NOTICE_LABEL, type HoldReason, type Notice } from '../../../core/notifications/notice';
import { NotificationStore } from '../../../core/notifications/notification-store';
import { Icon } from '../icon/icon';
import { TOAST_APPEARANCE } from './toast-appearance';

@Component({
  selector: 'app-toast',
  imports: [Icon],
  host: {
    class: 'flex items-start gap-3 rounded-md border border-l-4 bg-zinc-900 px-4 py-3 shadow-lg',
    '[class]': 'appearance().accent',
    '(keydown.escape)': 'close()',
    '(pointerenter)': 'hold("pointer")',
    '(pointerleave)': 'release("pointer")',
    '(focusin)': 'hold("focus")',
    '(focusout)': 'releaseFocus($event)',
  },
  template: `
    <app-icon class="mt-0.5 size-5" [name]="appearance().icon" />
    <p class="flex-1 text-sm text-zinc-100">
      <span class="sr-only">{{ label() }} : </span>{{ notice().text }}
    </p>
    <button
      #closeButton
      type="button"
      aria-label="Fermer la notification"
      class="-my-1.5 -mr-2 grid size-8 shrink-0 place-items-center rounded text-zinc-300 hover:text-white focus-visible:outline-2 focus-visible:outline-white"
      (click)="close()"
    >
      <app-icon class="size-4" name="x" />
    </button>
  `,
})
export class Toast {
  readonly notice = input.required<Notice>();

  private readonly notifications = inject(NotificationStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly closeButton = viewChild.required<ElementRef<HTMLButtonElement>>('closeButton');

  protected readonly appearance = computed(() => TOAST_APPEARANCE[this.notice().kind]);
  protected readonly label = computed(() => NOTICE_LABEL[this.notice().kind]);

  focus(): void {
    this.closeButton().nativeElement.focus();
  }

  protected close(): void {
    this.notifications.dismiss(this.notice().id);
  }

  protected hold(reason: HoldReason): void {
    this.notifications.hold(this.notice().id, reason);
  }

  protected release(reason: HoldReason): void {
    this.notifications.release(this.notice().id, reason);
  }

  protected releaseFocus(event: FocusEvent): void {
    const next = event.relatedTarget;
    if (next instanceof Node && this.host.nativeElement.contains(next)) return;
    this.release('focus');
  }
}
