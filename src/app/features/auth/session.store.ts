import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ZodError } from 'zod';
import { GetSessionResponse } from '../../core/models/session.model';
import { AuthGateway } from './domain/auth.gateway';

type SessionUser = NonNullable<GetSessionResponse>['user'];
type SessionState =
  | { readonly status: 'loading' }
  | { readonly status: 'anonymous' }
  | { readonly status: 'authenticated'; readonly user: SessionUser };
type SessionError = 'invalid-response' | 'unavailable' | 'sign-out-failed';

@Injectable({ providedIn: 'root' })
export class SessionStore {
  private readonly gateway = inject(AuthGateway);
  private readonly current = signal<SessionState>({ status: 'loading' });
  private readonly lastError = signal<SessionError | null>(null);

  readonly state = this.current.asReadonly();
  readonly error = this.lastError.asReadonly();
  readonly user = computed(() => {
    const state = this.current();
    return state.status === 'authenticated' ? state.user : null;
  });
  readonly isAuthenticated = computed(() => this.user() !== null);
  readonly viewerKey = computed(() => this.user()?.id ?? 'anon');
  private readonly firstRead = this.refresh();

  whenKnown(): Promise<void> {
    return this.firstRead;
  }

  markSignedOut(): void {
    this.current.set({ status: 'anonymous' });
  }

  async signOut(): Promise<void> {
    try {
      await firstValueFrom(this.gateway.signOut(), { defaultValue: undefined });
      this.current.set({ status: 'anonymous' });
      this.lastError.set(null);
    } catch {
      this.lastError.set('sign-out-failed');
    }
  }

  async refresh(): Promise<void> {
    try {
      const body = await firstValueFrom(this.gateway.getSession());
      this.current.set(
        body === null ? { status: 'anonymous' } : { status: 'authenticated', user: body.user },
      );
      this.lastError.set(null);
    } catch (cause) {
      this.current.set({ status: 'anonymous' });
      this.lastError.set(cause instanceof ZodError ? 'invalid-response' : 'unavailable');
    }
  }
}
