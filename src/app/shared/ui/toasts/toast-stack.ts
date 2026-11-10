import {
  Component,
  DOCUMENT,
  ElementRef,
  afterRenderEffect,
  inject,
  signal,
  untracked,
  viewChildren,
} from '@angular/core';
import { NotificationStore } from '../../../core/notifications/notification-store';
import { Toast } from './toast';

@Component({
  selector: 'app-toast-stack',
  imports: [Toast],
  host: {
    class:
      'pointer-events-none fixed inset-x-4 bottom-4 z-[60] flex max-h-[calc(100dvh-6rem)] flex-col gap-2 sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-96',
    '(document:pointerdown)': 'notePointerInput(true)',
    '(document:keydown)': 'notePointerInput(false)',
  },
  template: `
    <div role="status" aria-live="polite" aria-atomic="true" class="sr-only">{{ polite() }}</div>
    <div role="alert" aria-live="assertive" aria-atomic="true" class="sr-only">
      {{ assertive() }}
    </div>
    @if (notices().length > 0) {
      <ol aria-label="Notifications" class="flex flex-col gap-2" (focusout)="forgetFocus($event)">
        @for (notice of notices(); track notice.id) {
          <li
            class="pointer-events-auto"
            animate.enter="toast-enter"
            animate.leave="toast-leave"
            (focusin)="rememberFocus(notice.id, $event)"
          >
            <app-toast [notice]="notice" />
          </li>
        }
      </ol>
    }
  `,
})
export class ToastStack {
  private readonly notifications = inject(NotificationStore);
  private readonly document = inject(DOCUMENT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly toasts = viewChildren(Toast);

  protected readonly notices = this.notifications.notices;
  protected readonly polite = this.notifications.announcement('polite');
  protected readonly assertive = this.notifications.announcement('assertive');

  private readonly focusedId = signal<number | null>(null);
  private readonly focusOrigin = signal<HTMLElement | null>(null);
  private renderedIds: readonly number[] = [];
  private lastInputWasPointer = false;

  private readonly focusRepair = afterRenderEffect(() => {
    const ids = this.notices().map(({ id }) => id);
    const previousIds = this.renderedIds;
    this.renderedIds = ids;
    const lost = untracked(this.focusedId);
    if (lost === null || ids.includes(lost) || this.focusIsElsewhere()) return;

    this.focusedId.set(null);
    const evicted = ids.some((id) => !previousIds.includes(id));
    if (this.lastInputWasPointer && !evicted) {
      this.focusOrigin.set(null);
      return;
    }
    const successor = ids[Math.min(previousIds.indexOf(lost), ids.length - 1)];
    if (successor !== undefined) {
      untracked(this.toasts)
        .find((toast) => toast.notice().id === successor)
        ?.focus();
      return;
    }
    const origin = untracked(this.focusOrigin);
    this.focusOrigin.set(null);
    if (origin?.isConnected === true) origin.focus();
  });

  protected rememberFocus(id: number, event: FocusEvent): void {
    this.focusedId.set(id);
    const from = event.relatedTarget;
    if (from instanceof HTMLElement && !this.host.nativeElement.contains(from)) {
      this.focusOrigin.set(from);
    }
  }

  // Un focusout sans relatedTarget vient aussi d'un retrait du DOM : seule une cible encore connectée signale un départ.
  protected forgetFocus(event: FocusEvent): void {
    const next = event.relatedTarget;
    const leftStack =
      next instanceof Node
        ? !this.host.nativeElement.contains(next)
        : event.target instanceof Node && event.target.isConnected;
    if (leftStack) {
      this.focusedId.set(null);
      this.focusOrigin.set(null);
    }
  }

  protected notePointerInput(pointer: boolean): void {
    this.lastInputWasPointer = pointer;
  }

  private focusIsElsewhere(): boolean {
    const active = this.document.activeElement;
    return (
      active !== null &&
      active !== this.document.body &&
      active.isConnected &&
      !this.host.nativeElement.contains(active)
    );
  }
}
