import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { NotificationStore } from '../../../core/notifications/notification-store';
import { AccountSecurityFacade } from '../account-security.facade';
import { type SecurityFailure, alertMessageOf } from '../domain/security-failure';
import {
  INITIAL_SETUP,
  type TwoFactorSetupState,
  nextSetupState,
} from '../domain/two-factor-setup';
import { BackupCodes } from './backup-codes';
import { CollapsibleCard } from './collapsible-card';
import { CurrentPasswordStep } from './current-password-step';
import { TwoFactorWizard } from './two-factor-wizard';

type PasswordPrompt = 'disable' | 'regenerate';

const BUTTON_CLASS =
  'rounded-md bg-zinc-800 px-4 py-2.5 font-semibold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

@Component({
  selector: 'app-two-factor-section',
  imports: [BackupCodes, CollapsibleCard, CurrentPasswordStep, TwoFactorWizard],
  host: { class: 'block' },
  template: `
    <app-collapsible-card
      heading="Double authentification"
      headingId="two-factor-title"
      description="Un code à usage unique en plus de votre mot de passe."
      toggleLabel="Gérer la double authentification"
      [(open)]="open"
    >
      @if (failure(); as message) {
        <p
          role="alert"
          class="rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm text-red-100"
        >
          {{ message }}
        </p>
      }
      @if (wizardOpen()) {
        <app-two-factor-wizard [(setup)]="setup" (closed)="focusMainAction()" />
      } @else if (security.twoFactorEnabled()) {
        @if (renewedCodes(); as codes) {
          <app-backup-codes [codes]="codes" (acknowledged)="forgetRenewedCodes()" />
        } @else if (prompt() === 'disable') {
          <app-current-password-step
            confirmLabel="Désactiver"
            [action]="disable"
            (cancelled)="closePrompt()"
          />
        } @else if (prompt() === 'regenerate') {
          <app-current-password-step
            confirmLabel="Générer"
            [action]="regenerate"
            (cancelled)="closePrompt()"
          />
        } @else {
          <p class="text-sm text-zinc-300">
            Active : un code de votre application vous est demandé à chaque connexion.
          </p>
          <div class="flex flex-wrap gap-3">
            <button #mainAction type="button" (click)="openPrompt('disable')" [class]="buttonClass">
              Désactiver la double authentification
            </button>
            <button type="button" (click)="openPrompt('regenerate')" [class]="buttonClass">
              Générer de nouveaux codes de secours
            </button>
          </div>
        }
      } @else if (security.hasPassword()) {
        <p class="text-sm text-zinc-300">
          Un code de votre application d’authentification vous sera demandé à chaque connexion. Si
          vous perdez à la fois l’application et vos codes de secours, vous ne pourrez plus vous
          connecter.
        </p>
        <button #mainAction type="button" (click)="startSetup()" [class]="buttonClass">
          Activer la double authentification
        </button>
      } @else {
        <p class="text-sm text-zinc-300">
          Définissez d’abord un mot de passe pour activer la double authentification.
        </p>
      }
    </app-collapsible-card>
  `,
})
export class TwoFactorSection {
  protected readonly security = inject(AccountSecurityFacade);
  private readonly notifications = inject(NotificationStore);
  private readonly injector = inject(Injector);
  private readonly mainAction = viewChild<ElementRef<HTMLButtonElement>>('mainAction');

  protected readonly buttonClass = BUTTON_CLASS;
  protected readonly open = signal(false);
  protected readonly setup = signal<TwoFactorSetupState>(INITIAL_SETUP);
  protected readonly wizardOpen = computed(() => {
    const { step } = this.setup();
    return step !== 'idle' && step !== 'done';
  });
  protected readonly prompt = signal<PasswordPrompt | null>(null);
  protected readonly renewedCodes = signal<readonly string[] | null>(null);
  protected readonly failure = signal<string | null>(null);

  protected readonly disable = async (password: string): Promise<SecurityFailure | null> => {
    this.failure.set(null);
    const failure = await this.security.disableTwoFactor(password);
    if (failure !== null) return this.report(failure);
    this.prompt.set(null);
    this.setup.set(INITIAL_SETUP);
    this.notifications.notify({
      kind: 'success',
      text: 'La double authentification est désactivée.',
    });
    this.focusMainAction();
    return null;
  };

  protected readonly regenerate = async (password: string): Promise<SecurityFailure | null> => {
    this.failure.set(null);
    const outcome = await this.security.regenerateBackupCodes(password);
    if (outcome.kind === 'failed') return this.report(outcome.failure);
    this.prompt.set(null);
    this.renewedCodes.set(outcome.value);
    return null;
  };

  protected startSetup(): void {
    this.failure.set(null);
    this.setup.update((state) => nextSetupState(state, { type: 'start' }));
  }

  protected openPrompt(prompt: PasswordPrompt): void {
    this.failure.set(null);
    this.prompt.set(prompt);
  }

  protected closePrompt(): void {
    this.prompt.set(null);
    this.focusMainAction();
  }

  protected forgetRenewedCodes(): void {
    this.renewedCodes.set(null);
    this.focusMainAction();
  }

  /** Le bouton principal réapparaît à la fermeture d'une étape : le focus le suit au rendu. */
  protected focusMainAction(): void {
    afterNextRender(
      () => {
        this.mainAction()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  private report(failure: SecurityFailure): SecurityFailure {
    this.failure.set(alertMessageOf(failure));
    return failure;
  }
}
