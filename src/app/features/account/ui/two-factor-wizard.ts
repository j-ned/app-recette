import {
  Component,
  Injector,
  afterNextRender,
  computed,
  inject,
  model,
  output,
  signal,
} from '@angular/core';
import {
  FormRoot,
  type FieldTree,
  type TreeValidationResult,
  form,
  required,
} from '@angular/forms/signals';
import { NotificationStore } from '../../../core/notifications/notification-store';
import { AuthField } from '../../auth/ui/auth-field';
import { focusFirstInvalidField } from '../../auth/ui/auth-form-rules';
import { AccountSecurityFacade } from '../account-security.facade';
import { type SecurityFailure, alertMessageOf } from '../domain/security-failure';
import { manualKeyOf } from '../domain/totp-uri';
import {
  type TwoFactorSetupEvent,
  type TwoFactorSetupState,
  nextSetupState,
} from '../domain/two-factor-setup';
import { BackupCodes } from './backup-codes';
import { CurrentPasswordStep } from './current-password-step';
import { FocusOnArrival } from './focus-on-arrival';
import { TotpQrCode } from './totp-qr-code';

interface CodeEntry {
  readonly code: string;
}

@Component({
  selector: 'app-two-factor-wizard',
  imports: [AuthField, BackupCodes, CurrentPasswordStep, FocusOnArrival, FormRoot, TotpQrCode],
  host: { class: 'block space-y-4' },
  template: `
    @if (failure(); as message) {
      <p
        role="alert"
        class="rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm text-red-100"
      >
        {{ message }}
      </p>
    }
    @if (setup().step === 'awaiting-password') {
      <app-current-password-step
        confirmLabel="Continuer"
        [action]="enable"
        (cancelled)="close({ type: 'cancelled' })"
      />
    } @else if (totpURI(); as uri) {
      <h4 appFocusOnArrival class="font-bold text-white focus:outline-none">Scannez le QR code</h4>
      <p class="text-sm text-zinc-300">
        Ouvrez votre application d’authentification et scannez ce code, puis saisissez le code à 6
        chiffres qu’elle affiche.
      </p>
      <app-totp-qr-code [uri]="uri" />
      @if (manualKey(); as key) {
        <p class="text-sm text-zinc-300">Impossible de scanner ? Saisissez cette clé :</p>
        <p>
          <code class="font-mono text-white break-all">{{ key }}</code>
        </p>
      }
      <form [formRoot]="codeForm" class="space-y-4">
        <app-auth-field
          [field]="codeForm.code"
          inputId="two-factor-code"
          label="Code de vérification"
          type="text"
          autocomplete="one-time-code"
          inputMode="numeric"
        />
        <div class="flex flex-wrap gap-3">
          <button
            type="submit"
            [attr.aria-busy]="codeForm().submitting()"
            class="rounded-md bg-red-600 px-4 py-2.5 font-bold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Vérifier le code
          </button>
          <button
            type="button"
            (click)="close({ type: 'cancelled' })"
            class="rounded-md bg-zinc-800 px-4 py-2.5 font-semibold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Annuler
          </button>
        </div>
      </form>
    } @else if (backupCodes(); as codes) {
      <app-backup-codes [codes]="codes" (acknowledged)="close({ type: 'acknowledged' })" />
    }
  `,
})
export class TwoFactorWizard {
  private readonly security = inject(AccountSecurityFacade);
  private readonly notifications = inject(NotificationStore);
  private readonly injector = inject(Injector);

  /** Les codes de secours ne vivent que dans cet état, jamais dans un stockage du navigateur. */
  readonly setup = model.required<TwoFactorSetupState>();
  readonly closed = output();

  protected readonly failure = signal<string | null>(null);
  protected readonly totpURI = computed(() => {
    const state = this.setup();
    return state.step === 'scanning' || state.step === 'confirming' ? state.totpURI : null;
  });
  protected readonly manualKey = computed(() => {
    const uri = this.totpURI();
    return uri === null ? null : manualKeyOf(uri);
  });
  protected readonly backupCodes = computed(() => {
    const state = this.setup();
    return state.step === 'showing-codes' ? state.backupCodes : null;
  });

  private readonly entry = signal<CodeEntry>({ code: '' });
  protected readonly codeForm = form(
    this.entry,
    (path) => {
      required(path.code, {
        message: 'Saisissez le code à 6 chiffres affiché par votre application.',
      });
    },
    {
      submission: {
        action: (tree) => this.confirm(tree),
        onInvalid: focusFirstInvalidField,
      },
    },
  );

  protected readonly enable = async (password: string): Promise<SecurityFailure | null> => {
    this.failure.set(null);
    const outcome = await this.security.enableTwoFactor(password);
    if (outcome.kind === 'succeeded') {
      this.send({ type: 'enabled', ...outcome.value });
      return null;
    }
    this.failure.set(alertMessageOf(outcome.failure));
    return outcome.failure;
  };

  protected close(event: TwoFactorSetupEvent): void {
    const before = this.setup();
    this.send(event);
    if (this.setup() !== before) this.closed.emit();
  }

  private async confirm(tree: FieldTree<CodeEntry>): Promise<TreeValidationResult> {
    this.failure.set(null);
    this.send({ type: 'code-submitted' });
    const failure = await this.security.confirmTwoFactor(this.entry().code.trim());
    if (failure === null) {
      this.send({ type: 'confirmed' });
      this.notifications.notify({
        kind: 'success',
        text: 'La double authentification est activée.',
      });
      return undefined;
    }
    this.send({ type: 'code-refused' });
    if (failure.kind !== 'wrong-code') {
      this.failure.set(alertMessageOf(failure));
      return undefined;
    }
    afterNextRender(
      () => {
        tree.code().focusBoundControl();
      },
      { injector: this.injector },
    );
    return { kind: 'server', message: failure.message, fieldTree: tree.code };
  }

  private send(event: TwoFactorSetupEvent): void {
    this.setup.update((state) => nextSetupState(state, event));
  }
}
