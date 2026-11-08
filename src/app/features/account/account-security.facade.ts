import { Injectable, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { type Observable, firstValueFrom } from 'rxjs';
import { toAppError } from '../../core/http/http-problem';
import { BrowserLocation } from '../auth/infra/browser-location';
import { SessionStore } from '../auth/session.store';
import { orderSessions } from './domain/device-sessions';
import { hasPassword, isLinkedToGoogle, loginMethods } from './domain/login-methods';
import {
  type SecurityFailure,
  googleLinkFailureMessage,
  securityFailure,
} from './domain/security-failure';
import { type ChangePasswordRequest, SecurityGateway } from './domain/security.gateway';

@Injectable()
export class AccountSecurityFacade {
  private readonly gateway = inject(SecurityGateway);
  private readonly session = inject(SessionStore);
  private readonly location = inject(BrowserLocation);

  private readonly accounts = rxResource({
    params: () => this.session.user()?.id,
    stream: () => this.gateway.linkedAccounts(),
  });
  private readonly linked = computed(() => (this.accounts.hasValue() ? this.accounts.value() : []));
  private readonly reauth = signal(false);
  private readonly sessions = rxResource({
    params: () => this.session.user()?.id,
    stream: () => this.gateway.deviceSessions(),
  });

  readonly methodsLoaded = computed(() => this.accounts.hasValue());
  readonly methodsUnavailable = computed(() => this.accounts.error() !== undefined);
  readonly methodsRetrying = computed(() => this.methodsUnavailable() && this.accounts.isLoading());
  readonly hasPassword = computed(() => hasPassword(this.linked()));
  readonly isLinkedToGoogle = computed(() => isLinkedToGoogle(this.linked()));
  readonly loginMethods = computed(() => loginMethods(this.linked()));
  readonly reauthRequired = this.reauth.asReadonly();
  readonly deviceSessions = computed(() =>
    this.sessions.hasValue() ? orderSessions(this.sessions.value()) : [],
  );
  readonly devicesLoaded = computed(() => this.sessions.hasValue());
  readonly devicesUnavailable = computed(() => this.sessions.error() !== undefined);
  readonly devicesRetrying = computed(() => this.devicesUnavailable() && this.sessions.isLoading());

  reloadMethods(): void {
    this.accounts.reload();
  }

  async changePassword(request: ChangePasswordRequest): Promise<SecurityFailure | null> {
    const failure = await this.attempt(this.gateway.changePassword(request));
    if (failure === null) await this.session.refresh();
    return failure;
  }

  setPassword(newPassword: string): Promise<SecurityFailure | null> {
    return this.attemptThenReload(this.gateway.setPassword(newPassword), this.accounts);
  }

  async linkGoogle(): Promise<SecurityFailure | null> {
    try {
      this.location.assign(await firstValueFrom(this.gateway.googleLinkUrl()));
      return null;
    } catch (cause) {
      return { kind: 'refused', message: googleLinkFailureMessage(toAppError(cause)) };
    }
  }

  unlink(accountId: string): Promise<SecurityFailure | null> {
    return this.attemptThenReload(this.gateway.unlink(accountId), this.accounts);
  }

  reloadDevices(): void {
    this.sessions.reload();
  }

  revokeSession(sessionId: string): Promise<SecurityFailure | null> {
    return this.attemptThenReload(this.gateway.revokeSession(sessionId), this.sessions);
  }

  revokeOtherSessions(): Promise<SecurityFailure | null> {
    return this.attemptThenReload(this.gateway.revokeOtherSessions(), this.sessions);
  }

  private async attemptThenReload(
    command: Observable<void>,
    resource: { reload(): unknown },
  ): Promise<SecurityFailure | null> {
    const failure = await this.attempt(command);
    if (failure === null) resource.reload();
    return failure;
  }

  private async attempt(command: Observable<void>): Promise<SecurityFailure | null> {
    try {
      await firstValueFrom(command, { defaultValue: undefined });
      return null;
    } catch (cause) {
      const failure = securityFailure(toAppError(cause));
      if (failure.kind === 'reauth-required') this.reauth.set(true);
      return failure;
    }
  }
}
