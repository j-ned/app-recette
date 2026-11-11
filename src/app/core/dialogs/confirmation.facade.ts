import { Injectable, computed, signal } from '@angular/core';
import type { ConfirmationRequest } from './confirmation-request';

type PendingConfirmation = Readonly<{
  request: ConfirmationRequest;
  resolve: (confirmed: boolean) => void;
}>;

@Injectable({ providedIn: 'root' })
export class ConfirmationFacade {
  private readonly pending = signal<PendingConfirmation | null>(null);

  readonly request = computed(() => this.pending()?.request ?? null);

  ask(request: ConfirmationRequest): Promise<boolean> {
    this.answer(false);
    return new Promise((resolve) => {
      this.pending.set({ request, resolve });
    });
  }

  answer(confirmed: boolean): void {
    const pending = this.pending();
    if (pending === null) return;
    this.pending.set(null);
    pending.resolve(confirmed);
  }
}
