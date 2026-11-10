import { DestroyRef, Injectable, type Signal, computed, inject, signal } from '@angular/core';
import type { HoldReason, NoticeMessage, Politeness } from './notice';
import {
  EMPTY_STACK,
  announcement,
  dismiss,
  expire,
  hold,
  push,
  release,
  type NoticeStack,
} from './notice-stack';

@Injectable({ providedIn: 'root' })
export class NotificationStore {
  private readonly stack = signal<NoticeStack>(EMPTY_STACK);
  private nextId = 1;
  private timer: ReturnType<typeof setTimeout> | undefined;

  readonly notices = computed(() => this.stack().notices);

  private readonly announcements = {
    polite: computed(() => announcement(this.stack(), 'polite')),
    assertive: computed(() => announcement(this.stack(), 'assertive')),
  } as const satisfies Record<Politeness, Signal<string>>;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      clearTimeout(this.timer);
    });
  }

  announcement(politeness: Politeness): Signal<string> {
    return this.announcements[politeness];
  }

  notify(message: NoticeMessage): void {
    const id = this.nextId++;
    this.apply((stack, now) => push(stack, message, id, now));
  }

  dismiss(id: number): void {
    this.apply((stack) => dismiss(stack, id));
  }

  hold(id: number, reason: HoldReason): void {
    this.apply((stack, now) => hold(stack, id, reason, now));
  }

  release(id: number, reason: HoldReason): void {
    this.apply((stack, now) => release(stack, id, reason, now));
  }

  private apply(transition: (stack: NoticeStack, now: number) => NoticeStack): void {
    this.stack.update((stack) => transition(stack, Date.now()));
    this.reschedule();
  }

  // Hors PendingTasks à dessein : whenStable attendrait sinon l'échéance des toasts.
  private reschedule(): void {
    clearTimeout(this.timer);
    const deadlines = this.stack().notices.flatMap((notice) =>
      notice.kind !== 'error' && notice.timing.mode === 'running' ? [notice.timing.deadline] : [],
    );
    this.timer =
      deadlines.length === 0
        ? undefined
        : setTimeout(
            () => {
              this.apply(expire);
            },
            Math.max(0, Math.min(...deadlines) - Date.now()),
          );
  }
}
