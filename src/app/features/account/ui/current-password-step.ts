import { Component, Injector, afterNextRender, inject, input, output, signal } from '@angular/core';
import {
  FormRoot,
  type FieldTree,
  type TreeValidationResult,
  form,
  required,
} from '@angular/forms/signals';
import { AuthField } from '../../auth/ui/auth-field';
import { focusFirstInvalidField } from '../../auth/ui/auth-form-rules';
import type { SecurityFailure } from '../domain/security-failure';

interface PasswordEntry {
  readonly password: string;
}

@Component({
  selector: 'app-current-password-step',
  imports: [FormRoot, AuthField],
  host: { class: 'block' },
  template: `
    <form [formRoot]="passwordForm" class="space-y-4">
      <app-auth-field
        [field]="passwordForm.password"
        inputId="two-factor-password"
        label="Mot de passe actuel"
        type="password"
        autocomplete="current-password"
      />
      <div class="flex flex-wrap gap-3">
        <button
          type="submit"
          [attr.aria-busy]="passwordForm().submitting()"
          class="rounded-md bg-red-600 px-4 py-2.5 font-bold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          {{ confirmLabel() }}
        </button>
        <button
          type="button"
          (click)="cancelled.emit()"
          class="rounded-md bg-zinc-800 px-4 py-2.5 font-semibold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Annuler
        </button>
      </div>
    </form>
  `,
})
export class CurrentPasswordStep {
  readonly confirmLabel = input.required<string>();
  /** Seul le refus du mot de passe est rattaché au champ ; l'appelant annonce les autres. */
  readonly action = input.required<(password: string) => Promise<SecurityFailure | null>>();
  readonly cancelled = output();

  private readonly injector = inject(Injector);

  private readonly entry = signal<PasswordEntry>({ password: '' });
  protected readonly passwordForm = form(
    this.entry,
    (path) => {
      required(path.password, { message: 'Saisissez votre mot de passe actuel.' });
    },
    {
      submission: {
        action: (tree) => this.confirm(tree),
        onInvalid: focusFirstInvalidField,
      },
    },
  );

  constructor() {
    afterNextRender(() => {
      this.passwordForm.password().focusBoundControl();
    });
  }

  private async confirm(tree: FieldTree<PasswordEntry>): Promise<TreeValidationResult> {
    const failure = await this.action()(this.entry().password);
    if (failure?.kind !== 'wrong-current-password') return undefined;
    afterNextRender(
      () => {
        tree.password().focusBoundControl();
      },
      { injector: this.injector },
    );
    return { kind: 'server', message: failure.message, fieldTree: tree.password };
  }
}
