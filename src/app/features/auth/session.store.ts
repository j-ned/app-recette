import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { ZodError } from 'zod';
import { GetSessionResponse } from '../../core/models/session.model';
import { failureNotice } from '../../core/http/failure-message';
import type { NoticeMessage } from '../../core/notifications/notice';
import { NotificationStore } from '../../core/notifications/notification-store';
import { AuthGateway } from './domain/auth.gateway';

type SessionUser = NonNullable<GetSessionResponse>['user'];
type SessionState =
  | { readonly status: 'loading' }
  | { readonly status: 'anonymous' }
  | { readonly status: 'authenticated'; readonly user: SessionUser };
type SessionError = 'invalid-response' | 'unavailable';

const SIGNED_OUT: NoticeMessage = { kind: 'info', text: 'Déconnexion effectuée.' };

// Un 401 dit que le serveur n'a déjà plus de session : la garder ici contredirait le serveur.
const sessionAlreadyGone = (cause: unknown): boolean =>
  cause instanceof HttpErrorResponse && cause.status === 401;

@Injectable({ providedIn: 'root' })
export class SessionStore {
  private readonly gateway = inject(AuthGateway);
  private readonly notifications = inject(NotificationStore);
  private readonly current = signal<SessionState>({ status: 'loading' });
  private readonly lastError = signal<SessionError | null>(null);

  readonly state = this.current.asReadonly();
  readonly error = this.lastError.asReadonly();
  readonly user = computed(() => {
    const state = this.current();
    return state.status === 'authenticated' ? state.user : null;
  });
  readonly isAuthenticated = computed(() => this.user() !== null);
  private readonly hasAdminRole = computed(() => this.user()?.role === 'admin');
  /** Comme côté serveur : le rôle admin n'ouvre rien sans double authentification. */
  readonly isAdmin = computed(() => this.hasAdminRole() && this.user()?.twoFactorEnabled === true);
  readonly adminNeedsTwoFactor = computed(() => this.hasAdminRole() && !this.isAdmin());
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
    } catch (cause) {
      if (!sessionAlreadyGone(cause)) {
        this.notifications.notify(failureNotice(cause));
        return;
      }
    }
    this.current.set({ status: 'anonymous' });
    this.lastError.set(null);
    this.notifications.notify(SIGNED_OUT);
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
