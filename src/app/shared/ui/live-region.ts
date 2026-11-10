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
    <div role="status" aria-live="polite" aria-atomic="true" [class]="politeClasses()">
      {{ politeText() }}
    </div>
    <div role="alert" aria-live="assertive" aria-atomic="true" [class]="assertiveClasses()">
      {{ assertiveText() }}
    </div>
  `,
})
export class LiveRegion {
  private readonly notifications = inject(NotificationStore);

  protected readonly politeText = this.notifications.announcement('polite');
  protected readonly assertiveText = this.notifications.announcement('assertive');
  protected readonly politeClasses = computed(() =>
    this.politeText() ? `${MESSAGE_CLASSES} bg-zinc-800` : '',
  );
  protected readonly assertiveClasses = computed(() =>
    this.assertiveText() ? `${MESSAGE_CLASSES} bg-red-700` : '',
  );
}
