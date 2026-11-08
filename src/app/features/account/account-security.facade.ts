import { Injectable, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { type Observable, firstValueFrom } from 'rxjs';
import { toAppError } from '../../core/http/http-problem';
import { SessionStore } from '../auth/session.store';
import { hasPassword, isLinkedToGoogle } from './domain/login-methods';
import { type SecurityFailure, securityFailure } from './domain/security-failure';
import { type ChangePasswordRequest, SecurityGateway } from './domain/security.gateway';

@Injectable()
export class AccountSecurityFacade {
  private readonly gateway = inject(SecurityGateway);
  private readonly session = inject(SessionStore);

  private readonly accounts = rxResource({
    params: () => this.session.user()?.id,
    stream: () => this.gateway.linkedAccounts(),
  });
  private readonly linked = computed(() => (this.accounts.hasValue() ? this.accounts.value() : []));
  private readonly reauth = signal(false);

  readonly methodsLoaded = computed(() => this.accounts.hasValue());
  readonly methodsUnavailable = computed(() => this.accounts.error() !== undefined);
  readonly methodsRetrying = computed(() => this.methodsUnavailable() && this.accounts.isLoading());
  readonly hasPassword = computed(() => hasPassword(this.linked()));
  readonly isLinkedToGoogle = computed(() => isLinkedToGoogle(this.linked()));
  readonly reauthRequired = this.reauth.asReadonly();

  reloadMethods(): void {
    this.accounts.reload();
  }

  async changePassword(request: ChangePasswordRequest): Promise<SecurityFailure | null> {
    const failure = await this.attempt(this.gateway.changePassword(request));
    if (failure === null) await this.session.refresh();
    return failure;
  }

  async setPassword(newPassword: string): Promise<SecurityFailure | null> {
    const failure = await this.attempt(this.gateway.setPassword(newPassword));
    if (failure === null) this.accounts.reload();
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
