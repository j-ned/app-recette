import {
  Component,
  type ElementRef,
  input,
  linkedSignal,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormField, form } from '@angular/forms/signals';
import type { InvitationDuration } from '../../../core/models/group.model';
import {
  INVITATION_DURATIONS,
  type InvitationDurationChoice,
  invitationDurationDays,
} from '../domain/invitation-duration';
import { SECONDARY_BUTTON_CLASS } from './secondary-button';

@Component({
  selector: 'app-invitation-panel',
  imports: [FormField],
  host: { class: 'block' },
  template: `
    <section aria-labelledby="group-invite-title" class="space-y-3">
      <h2
        #title
        id="group-invite-title"
        tabindex="-1"
        class="text-xl font-bold text-white focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      >
        Inviter
      </h2>
      @if (status(); as status) {
        <p class="text-sm text-zinc-300">{{ status }}</p>
      }
      @if (link(); as link) {
        <div class="space-y-2">
          <label for="group-invitation-link" class="block text-sm font-semibold text-zinc-300">
            Lien d’invitation
          </label>
          <input
            #linkField
            id="group-invitation-link"
            type="text"
            readonly
            [value]="link"
            [attr.aria-describedby]="copyFailed() ? 'group-invitation-copy-fallback' : null"
            class="w-full rounded-md border border-zinc-500 bg-zinc-900 px-3 py-2 text-sm text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          />
          @if (copyFailed()) {
            <p id="group-invitation-copy-fallback" class="text-sm text-zinc-300">
              Copie impossible : le lien est sélectionné, copiez-le avec Ctrl+C ou un appui long.
            </p>
          }
          <p class="text-sm text-zinc-400">
            Ce lien ne sera plus affiché après avoir quitté la page.
          </p>
          <button type="button" (click)="copy()" [class]="buttonClass">Copier le lien</button>
        </div>
      }
      <fieldset class="flex flex-wrap gap-x-4 gap-y-2 text-sm text-zinc-300">
        <legend class="mb-1 font-semibold">Durée du lien</legend>
        @for (duration of durations; track duration.choice) {
          <label class="flex items-center gap-2">
            <input
              type="radio"
              [value]="duration.choice"
              [formField]="durationForm.duration"
              class="accent-red-600"
            />
            {{ duration.label }}
          </label>
        }
      </fieldset>
      <div class="flex flex-wrap gap-3">
        <button type="button" (click)="issue()" [class]="buttonClass">
          {{ status() === null ? 'Créer le lien' : 'Créer un nouveau lien' }}
        </button>
        @if (status() !== null) {
          <button type="button" (click)="revokeRequested.emit()" [class]="buttonClass">
            Révoquer le lien
          </button>
        }
      </div>
    </section>
  `,
})
export class InvitationPanel {
  readonly status = input.required<string | null>();
  readonly link = input.required<string | null>();
  readonly issueRequested = output<InvitationDuration>();
  readonly revokeRequested = output();
  readonly copyRequested = output();

  protected readonly durations = INVITATION_DURATIONS;
  protected readonly buttonClass = SECONDARY_BUTTON_CLASS;
  protected readonly durationForm = form(
    signal<{ duration: InvitationDurationChoice }>({ duration: '7' }),
  );
  protected readonly copyFailed = linkedSignal({ source: this.link, computation: () => false });

  private readonly titleRef = viewChild.required<ElementRef<HTMLElement>>('title');
  private readonly linkFieldRef = viewChild<ElementRef<HTMLInputElement>>('linkField');

  focusHeading(): void {
    this.titleRef().nativeElement.focus();
  }

  selectLinkForManualCopy(): void {
    this.copyFailed.set(true);
    const field = this.linkFieldRef()?.nativeElement;
    field?.focus();
    field?.select();
  }

  protected copy(): void {
    this.copyFailed.set(false);
    this.copyRequested.emit();
  }

  protected issue(): void {
    this.issueRequested.emit(invitationDurationDays(this.durationForm.duration().value()));
  }
}
