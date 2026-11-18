import {
  Component,
  type ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import {
  type FieldTree,
  FormField,
  FormRoot,
  type TreeValidationResult,
  form,
  validateStandardSchema,
} from '@angular/forms/signals';
import {
  MessageBodySchema,
  type SendMessageInput,
  SendMessageSchema,
} from '../../../core/models/message.model';
import { focusFirstInvalidField } from '../../auth/ui/auth-form-rules';
import type { PickableRecipe } from '../domain/recipe-picker';
import type { SendOutcome } from '../domain/send-outcome';
import { RecipePickerDialog } from './recipe-picker-dialog';
import { SECONDARY_BUTTON_CLASS } from './secondary-button';

const BODY_MAX = 1000;
const SENT_STATUS = 'Message envoyé.';
const RECIPE_GONE = 'Cette recette n’est plus disponible.';

type Draft = Readonly<{ body: string; recipe: PickableRecipe | null }>;
const EMPTY_DRAFT: Draft = { body: '', recipe: null };

@Component({
  selector: 'app-message-composer',
  imports: [FormRoot, FormField, RecipePickerDialog],
  host: { class: 'block' },
  template: `
    <form [formRoot]="messageForm" class="space-y-2">
      <label for="message-body" class="block text-sm font-medium text-zinc-200"
        >Votre message</label
      >
      <textarea
        id="message-body"
        rows="3"
        [formField]="messageForm.body"
        [attr.aria-invalid]="error() !== null"
        [attr.aria-describedby]="describedBy()"
        class="w-full rounded-md border border-zinc-500 bg-zinc-900 px-3 py-2 text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
      ></textarea>
      <div class="flex flex-wrap items-center gap-2">
        @if (draft().recipe; as recipe) {
          <p class="text-sm text-zinc-200">Recette citée : {{ recipe.title }}</p>
          <button
            #removeCitationButton
            type="button"
            (click)="removeCitation()"
            [attr.aria-describedby]="citationError() === null ? null : 'message-citation-error'"
            [class]="buttonClass"
          >
            Retirer la recette
          </button>
          @if (citationError(); as message) {
            <p id="message-citation-error" class="text-sm text-red-300">{{ message }}</p>
          }
        } @else {
          <button #citeButton type="button" (click)="picking.set(true)" [class]="buttonClass">
            Citer une recette
          </button>
        }
      </div>
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div class="space-y-1">
          <p id="message-counter" class="text-sm text-zinc-400">{{ length() }}/{{ bodyMax }}</p>
          @if (error(); as message) {
            <p id="message-error" class="text-sm text-red-300">{{ message }}</p>
          }
        </div>
        <button
          type="submit"
          [attr.aria-busy]="messageForm().submitting()"
          class="cursor-pointer rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          Envoyer
        </button>
      </div>
      <p role="status" class="sr-only">{{ status() }}</p>
    </form>
    @if (picking()) {
      <app-recipe-picker-dialog (confirmed)="cite($event)" (dismissed)="picking.set(false)" />
    }
  `,
})
export class MessageComposer {
  readonly send = input.required<(input: SendMessageInput) => Promise<SendOutcome>>();

  protected readonly bodyMax = BODY_MAX;
  protected readonly buttonClass = SECONDARY_BUTTON_CLASS;

  private readonly injector = inject(Injector);
  private readonly citeButton = viewChild<ElementRef<HTMLButtonElement>>('citeButton');
  private readonly removeCitationButton =
    viewChild<ElementRef<HTMLButtonElement>>('removeCitationButton');

  protected readonly draft = signal<Draft>(EMPTY_DRAFT);
  protected readonly messageForm = form(
    this.draft,
    (path) => {
      validateStandardSchema(path.body, MessageBodySchema);
    },
    { submission: { action: (draft) => this.submit(draft), onInvalid: focusFirstInvalidField } },
  );
  protected readonly status = signal('');
  protected readonly picking = signal(false);

  // Unités UTF-16, comme la borne du serveur : un émoji compte pour deux.
  protected readonly length = computed(() => this.draft().body.length);
  protected readonly error = computed(() => {
    const state = this.messageForm.body();
    return state.touched() ? (state.errors()[0]?.message ?? null) : null;
  });
  protected readonly citationError = computed(
    () => this.messageForm.recipe().errors()[0]?.message ?? null,
  );
  protected readonly describedBy = computed(() =>
    this.error() === null ? 'message-counter' : 'message-counter message-error',
  );

  protected cite(recipe: PickableRecipe): void {
    this.picking.set(false);
    this.draft.update((draft) => ({ ...draft, recipe }));
    this.afterRender(() => {
      this.focus();
    });
  }

  protected removeCitation(): void {
    this.draft.update((draft) => ({ ...draft, recipe: null }));
    this.afterRender(() => this.citeButton()?.nativeElement.focus());
  }

  focus(): void {
    this.messageForm.body().focusBoundControl();
  }

  private afterRender(focus: () => void): void {
    afterNextRender(focus, { injector: this.injector });
  }

  private async submit(draft: FieldTree<Draft>): Promise<TreeValidationResult> {
    this.status.set('');
    const { body, recipe } = draft().value();
    const outcome = await this.send()(
      SendMessageSchema.parse({ body, recipeId: recipe?.id ?? null }),
    );
    switch (outcome) {
      case 'sent':
        draft().reset(EMPTY_DRAFT);
        this.status.set(SENT_STATUS);
        draft.body().focusBoundControl();
        return undefined;
      case 'recipe-unavailable':
        this.removeCitationButton()?.nativeElement.focus();
        return { kind: 'recipe-unavailable', message: RECIPE_GONE, fieldTree: draft.recipe };
      case 'read-only':
      case 'failed':
        return undefined;
    }
  }
}
