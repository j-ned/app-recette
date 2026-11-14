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
import {
  FormField,
  FormRoot,
  type FieldTree,
  type TreeValidationResult,
  form,
} from '@angular/forms/signals';
import { firstValueFrom } from 'rxjs';
import type { MyRecipes } from '../../../core/models/account.model';
import { NotificationStore } from '../../../core/notifications/notification-store';
import { AuthField } from '../../auth/ui/auth-field';
import { AccountSecurityFacade } from '../account-security.facade';
import { AccountGateway } from '../domain/account.gateway';
import { alertMessageOf } from '../domain/security-failure';
import { FocusOnArrival } from './focus-on-arrival';

type Step =
  | { readonly kind: 'closed' }
  | { readonly kind: 'counting' }
  | { readonly kind: 'confirming'; readonly notice: string };

interface Confirmation {
  readonly password: string;
  readonly understood: boolean;
}

const EMPTY_CONFIRMATION: Confirmation = { password: '', understood: false };

const BUTTON_CLASS =
  'rounded-lg px-4 py-2.5 font-semibold text-white cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

function publishedRecipesNotice({ recipes, hasMore }: MyRecipes): string {
  if (hasMore) {
    return `Plus de ${String(recipes.length)} recettes publiées seront supprimées avec votre compte.`;
  }
  if (recipes.length === 0) return 'Vous n’avez publié aucune recette.';
  if (recipes.length === 1) return 'Votre recette publiée sera supprimée avec votre compte.';
  return `Vos ${String(recipes.length)} recettes publiées seront supprimées avec votre compte.`;
}

@Component({
  selector: 'app-delete-account-section',
  imports: [AuthField, FocusOnArrival, FormField, FormRoot],
  host: { class: 'block' },
  template: `
    <section
      aria-labelledby="delete-account-title"
      class="space-y-4 rounded-2xl border border-red-500/50 bg-red-950/20 p-5 sm:p-6"
    >
      <p class="text-xs font-bold tracking-wider text-red-400 uppercase">Zone de danger</p>
      <h3 id="delete-account-title" class="text-lg font-bold text-red-400">Supprimer mon compte</h3>
      <p class="text-sm text-zinc-300">
        Vos informations, vos favoris et vos recettes publiées seront effacés.
      </p>
      <p class="text-sm text-zinc-300">Vos groupes passent à leur membre le plus ancien.</p>
      <p class="text-sm font-semibold text-zinc-100">
        Cette action est définitive et ne peut pas être annulée.
      </p>
      @if (failure(); as message) {
        <p
          role="alert"
          class="rounded-md border border-red-500/60 bg-red-950/60 p-3 text-sm text-red-100"
        >
          {{ message }}
        </p>
      }
      @let current = step();
      @if (current.kind === 'confirming') {
        <form [formRoot]="confirmationForm" class="space-y-4">
          <h4 appFocusOnArrival class="text-base font-bold text-white focus:outline-none">
            Confirmer la suppression
          </h4>
          <p class="text-sm text-zinc-200">{{ current.notice }}</p>
          @if (security.hasPassword()) {
            <app-auth-field
              [field]="confirmationForm.password"
              inputId="delete-account-password"
              label="Mot de passe actuel"
              type="password"
              autocomplete="current-password"
            />
          } @else {
            <div class="flex items-center gap-2">
              <input
                id="delete-account-understood"
                type="checkbox"
                [formField]="confirmationForm.understood"
                class="size-4 accent-red-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              />
              <label for="delete-account-understood" class="text-sm text-zinc-200">
                Je comprends que cette action est définitive
              </label>
            </div>
          }
          <div class="flex flex-wrap gap-3">
            <button
              type="submit"
              [disabled]="!confirmed() || confirmationForm().submitting()"
              [attr.aria-busy]="confirmationForm().submitting()"
              [class]="buttonClass"
              class="bg-red-600 font-bold disabled:cursor-not-allowed disabled:opacity-60"
            >
              Supprimer définitivement
            </button>
            <button type="button" (click)="cancel()" [class]="buttonClass" class="bg-zinc-800">
              Annuler
            </button>
          </div>
        </form>
      } @else {
        <button
          #startButton
          type="button"
          (click)="start()"
          [attr.aria-busy]="current.kind === 'counting'"
          [class]="buttonClass"
          class="bg-red-600 font-bold"
        >
          Supprimer mon compte
        </button>
      }
    </section>
  `,
})
export class DeleteAccountSection {
  protected readonly security = inject(AccountSecurityFacade);
  private readonly account = inject(AccountGateway);
  private readonly notifications = inject(NotificationStore);
  private readonly injector = inject(Injector);
  private readonly startButton = viewChild<ElementRef<HTMLButtonElement>>('startButton');

  protected readonly buttonClass = BUTTON_CLASS;
  protected readonly step = signal<Step>({ kind: 'closed' });
  protected readonly failure = signal<string | null>(null);

  private readonly confirmation = signal<Confirmation>(EMPTY_CONFIRMATION);
  protected readonly confirmationForm = form(this.confirmation, {
    submission: { action: (tree) => this.deleteAccount(tree) },
  });
  protected readonly confirmed = computed(() =>
    this.security.hasPassword()
      ? this.confirmation().password !== ''
      : this.confirmation().understood,
  );

  protected async start(): Promise<void> {
    if (this.step().kind === 'counting') return;
    this.failure.set(null);
    this.step.set({ kind: 'counting' });
    try {
      const published = await firstValueFrom(this.account.myRecipes());
      this.confirmation.set(EMPTY_CONFIRMATION);
      this.step.set({ kind: 'confirming', notice: publishedRecipesNotice(published) });
    } catch {
      // Sans le décompte, l'utilisateur ne saurait pas ce qu'il efface : on ne propose pas la suite.
      this.step.set({ kind: 'closed' });
      this.failure.set('Impossible de compter vos recettes publiées. Réessayez plus tard.');
    }
  }

  protected cancel(): void {
    this.step.set({ kind: 'closed' });
    afterNextRender(
      () => {
        this.startButton()?.nativeElement.focus();
      },
      { injector: this.injector },
    );
  }

  private async deleteAccount(tree: FieldTree<Confirmation>): Promise<TreeValidationResult> {
    if (!this.confirmed()) return undefined;
    this.failure.set(null);
    const withPassword = this.security.hasPassword();
    const failure = await this.security.deleteAccount(
      withPassword ? this.confirmation().password : undefined,
    );
    if (failure === null) {
      this.notifications.notify({ kind: 'success', text: 'Votre compte a été supprimé.' });
      return undefined;
    }
    if (failure.kind !== 'wrong-current-password' || !withPassword) {
      this.failure.set(alertMessageOf(failure));
      return undefined;
    }
    afterNextRender(
      () => {
        tree.password().focusBoundControl();
      },
      { injector: this.injector },
    );
    return { kind: 'server', message: failure.message, fieldTree: tree.password };
  }
}
