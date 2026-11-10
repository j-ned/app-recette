import { Component, Injector, afterNextRender, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  FormRoot,
  type FieldTree,
  type TreeValidationResult,
  form,
  required,
} from '@angular/forms/signals';
import { type Observable, firstValueFrom, map } from 'rxjs';
import type { AppError } from '../../../core/http/app-error';
import { toAppError } from '../../../core/http/http-problem';
import { NotificationStore } from '../../../core/notifications/notification-store';
import { authErrorMessage } from '../domain/auth-error-message';
import { AuthGateway } from '../domain/auth.gateway';
import { returnUrlQuery, safeReturnUrl } from '../domain/return-url';
import { withoutSignInMarker } from '../domain/sign-in-marker';
import { signedInNotice } from '../domain/signed-in-notice';
import { SessionStore } from '../session.store';
import { AuthCard } from './auth-card';
import { AuthField } from './auth-field';
import { focusFirstInvalidField } from './auth-form-rules';

type SecondFactorMethod = 'totp' | 'backup-code';

type Refusal =
  | { readonly kind: 'field'; readonly message: string }
  | { readonly kind: 'alert'; readonly message: string; readonly restart: boolean };

const MISSING_CODE: Readonly<Record<SecondFactorMethod, string>> = {
  totp: 'Saisissez le code à 6 chiffres affiché par votre application.',
  'backup-code': 'Saisissez l’un de vos codes de secours.',
};

const FIELD_REFUSALS: ReadonlyMap<string, string> = new Map([
  ['INVALID_CODE', 'Code incorrect. Vérifiez votre application et réessayez.'],
  ['INVALID_BACKUP_CODE', 'Ce code de secours est incorrect ou a déjà été utilisé.'],
]);

const RESTART_REFUSALS: ReadonlyMap<string, string> = new Map([
  ['INVALID_TWO_FACTOR_COOKIE', 'Cette vérification a expiré. Recommencez la connexion.'],
  [
    'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE',
    'Trop d’essais pour cette connexion. Recommencez la connexion.',
  ],
]);

@Component({
  selector: 'app-second-factor-page',
  imports: [FormRoot, RouterLink, AuthCard, AuthField],
  template: `
    <app-auth-card heading="Vérification en deux étapes">
      @if (alert(); as refusal) {
        <div class="space-y-3 rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm">
          <p role="alert" class="text-red-100">{{ refusal.message }}</p>
          @if (refusal.restart) {
            <a
              routerLink="/connexion"
              [queryParams]="returnQuery()"
              class="inline-block font-semibold text-white underline underline-offset-2 rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              Recommencer la connexion
            </a>
          }
        </div>
      }

      <p class="text-sm text-zinc-300">
        @if (method() === 'totp') {
          Saisissez le code affiché par votre application d’authentification.
        } @else {
          Saisissez l’un des codes de secours notés lors de l’activation. Chacun ne sert qu’une
          fois.
        }
      </p>

      <form [formRoot]="verifyForm" class="space-y-5">
        @if (method() === 'totp') {
          <app-auth-field
            [field]="verifyForm.code"
            inputId="second-factor-totp"
            label="Code de vérification"
            type="text"
            autocomplete="one-time-code"
            inputMode="numeric"
          />
        } @else {
          <app-auth-field
            [field]="verifyForm.code"
            inputId="second-factor-backup-code"
            label="Code de secours"
            type="text"
            autocomplete="off"
          />
        }
        <button
          type="submit"
          [attr.aria-busy]="verifyForm().submitting()"
          class="w-full rounded-md bg-red-600 px-4 py-2.5 font-bold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Vérifier
        </button>
      </form>
      <button
        type="button"
        (click)="switchMethod()"
        class="w-full rounded-md border border-zinc-500 px-4 py-2.5 font-semibold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        {{
          method() === 'totp' ? 'Utiliser un code de secours' : 'Utiliser le code de l’application'
        }}
      </button>
    </app-auth-card>
  `,
})
export default class SecondFactorPage {
  private readonly gateway = inject(AuthGateway);
  private readonly session = inject(SessionStore);
  private readonly notifications = inject(NotificationStore);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly returnUrl = toSignal(
    inject(ActivatedRoute).queryParamMap.pipe(
      map((params) => withoutSignInMarker(safeReturnUrl(params.get('returnUrl')))),
    ),
    { requireSync: true },
  );
  protected readonly returnQuery = computed(() => returnUrlQuery(this.returnUrl()));

  protected readonly method = signal<SecondFactorMethod>('totp');
  protected readonly alert = signal<Extract<Refusal, { kind: 'alert' }> | null>(null);

  private readonly entry = signal({ code: '' });
  protected readonly verifyForm = form(
    this.entry,
    (path) => {
      required(path.code, { message: () => MISSING_CODE[this.method()] });
    },
    {
      submission: {
        action: (tree) => this.verify(tree),
        onInvalid: focusFirstInvalidField,
      },
    },
  );

  protected switchMethod(): void {
    this.method.update((method) => (method === 'totp' ? 'backup-code' : 'totp'));
    this.alert.set(null);
    this.entry.set({ code: '' });
    this.verifyForm().reset();
  }

  private async verify(tree: FieldTree<{ code: string }>): Promise<TreeValidationResult> {
    this.alert.set(null);
    try {
      await firstValueFrom(this.verification(this.entry().code.trim()), {
        defaultValue: undefined,
      });
    } catch (cause) {
      const refusal = refusalOf(toAppError(cause));
      if (refusal.kind === 'alert') {
        this.alert.set(refusal);
        return undefined;
      }
      afterNextRender(
        () => {
          tree.code().focusBoundControl();
        },
        { injector: this.injector },
      );
      return { kind: 'server', message: refusal.message, fieldTree: tree.code };
    }
    await this.session.refresh();
    const user = this.session.user();
    if (user !== null) {
      this.notifications.notify(signedInNotice(user.name));
      await this.router.navigateByUrl(this.returnUrl());
    } else {
      this.alert.set({
        kind: 'alert',
        message: authErrorMessage({ kind: 'server' }, 'verify'),
        restart: false,
      });
    }
    return undefined;
  }

  private verification(code: string): Observable<void> {
    return this.method() === 'totp'
      ? this.gateway.verifyTotp(code)
      : this.gateway.verifyBackupCode(code);
  }
}

/** Verrou natif du plugin : 10 échecs consécutifs, 15 minutes, sans `Retry-After`. */
const ACCOUNT_LOCKED = 'Trop d’essais : ce compte est verrouillé pendant 15 minutes.';

function refusalOf(error: AppError): Refusal {
  const code = 'code' in error ? error.code : undefined;
  const fieldMessage = code === undefined ? undefined : FIELD_REFUSALS.get(code);
  if (fieldMessage !== undefined) return { kind: 'field', message: fieldMessage };
  const restartMessage = code === undefined ? undefined : RESTART_REFUSALS.get(code);
  if (restartMessage !== undefined)
    return { kind: 'alert', message: restartMessage, restart: true };
  if (code === 'ACCOUNT_TEMPORARILY_LOCKED') {
    return { kind: 'alert', message: ACCOUNT_LOCKED, restart: false };
  }
  return { kind: 'alert', message: authErrorMessage(error, 'verify'), restart: false };
}
