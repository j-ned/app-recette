import { Injectable, signal } from '@angular/core';

type NotificationKind = 'info' | 'error';
type Notification = { readonly kind: NotificationKind; readonly text: string } | null;

@Injectable({ providedIn: 'root' })
export class NotificationStore {
  private readonly message = signal<Notification>(null);

  readonly current = this.message.asReadonly();

  notify(kind: NotificationKind, text: string): void {
    this.message.set({ kind, text });
  }

  dismiss(): void {
    this.message.set(null);
  }
}
