import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, PendingTasks, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom, map } from 'rxjs';
import { MessagesGateway } from './domain/messages.gateway';

type OpeningState = 'opening' | 'unavailable' | 'failed';

@Injectable()
export class NewConversationFacade {
  private readonly gateway = inject(MessagesGateway);
  private readonly router = inject(Router);
  private readonly pendingTasks = inject(PendingTasks);

  private readonly memberId = toSignal(
    inject(ActivatedRoute).paramMap.pipe(map((params) => params.get('memberId') ?? '')),
    { requireSync: true },
  );
  private readonly current = signal<OpeningState>('opening');

  readonly state = this.current.asReadonly();

  private readonly openOnArrival = effect(() => {
    const memberId = this.memberId();
    untracked(() => void this.open(memberId));
  });

  retry(): void {
    void this.open(this.memberId());
  }

  private async open(memberId: string): Promise<void> {
    this.current.set('opening');
    const release = this.pendingTasks.add();
    try {
      const { id } = await firstValueFrom(this.gateway.open(memberId));
      await this.router.navigate(['/messages', id], { replaceUrl: true });
    } catch (cause) {
      // Un même refus pour un inconnu, soi-même ou un non co-membre : rien n'est révélé.
      const refused = cause instanceof HttpErrorResponse && cause.status === 422;
      this.current.set(refused ? 'unavailable' : 'failed');
    } finally {
      release();
    }
  }
}
