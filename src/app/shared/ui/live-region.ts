import { Component, computed, inject } from '@angular/core';
import { NotificationStore } from '../../core/notifications/notification-store';

const MESSAGE_CLASSES = 'rounded-md px-4 py-3 text-sm text-white shadow-lg pointer-events-auto';

@Component({
  selector: 'app-live-region',
  host: {
    class:
      'fixed inset-x-4 bottom-4 z-[60] flex flex-col items-center gap-2 pointer-events-none sm:inset-x-auto sm:right-6',
  },
  template: `
    <div role="status" aria-live="polite" aria-atomic="true" [class]="infoClasses()">
      {{ infoText() }}
    </div>
    <div role="alert" aria-live="assertive" aria-atomic="true" [class]="errorClasses()">
      {{ errorText() }}
    </div>
  `,
})
export class LiveRegion {
  private readonly notifications = inject(NotificationStore);

  protected readonly infoText = computed(() => this.textOf('info'));
  protected readonly errorText = computed(() => this.textOf('error'));
  protected readonly infoClasses = computed(() =>
    this.infoText() ? `${MESSAGE_CLASSES} bg-zinc-800` : '',
  );
  protected readonly errorClasses = computed(() =>
    this.errorText() ? `${MESSAGE_CLASSES} bg-red-700` : '',
  );

  private textOf(kind: 'info' | 'error'): string {
    const current = this.notifications.current();
    return current?.kind === kind ? current.text : '';
  }
}
