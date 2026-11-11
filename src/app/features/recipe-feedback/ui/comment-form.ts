import { Component, afterNextRender, computed, input, linkedSignal, output } from '@angular/core';
import { FormField, FormRoot, form, validateStandardSchema } from '@angular/forms/signals';
import {
  CommentBodySchema,
  type CommentKind,
  type CreateCommentInput,
  CreateCommentSchema,
} from '../../../core/models/recipe-comment.model';
import { focusFirstInvalidField } from '../../auth/ui/auth-form-rules';

type CommentDraft = Readonly<{ kind: CommentKind; body: string }>;

const EMPTY_DRAFT: CommentDraft = { kind: 'avis', body: '' };

const MAX_LENGTH = 500;

@Component({
  selector: 'app-comment-form',
  imports: [FormRoot, FormField],
  host: { class: 'block' },
  template: `
    <form [formRoot]="commentForm" (keydown.escape)="onEscape($event)" class="space-y-3">
      <fieldset class="flex flex-wrap gap-x-4 gap-y-2 text-sm text-zinc-200">
        <legend class="mb-1 font-medium">Type</legend>
        <label class="flex items-center gap-2">
          <input type="radio" value="avis" [formField]="commentForm.kind" class="accent-red-600" />
          Avis
        </label>
        <label class="flex items-center gap-2">
          <input
            type="radio"
            value="suggestion"
            [formField]="commentForm.kind"
            class="accent-red-600"
          />
          Suggestion de modification
        </label>
      </fieldset>
      <div class="space-y-1">
        <label [for]="fieldId()" class="block text-sm font-medium text-zinc-200"
          >Votre commentaire</label
        >
        <textarea
          [id]="fieldId()"
          rows="3"
          [formField]="commentForm.body"
          [attr.aria-invalid]="error() !== null"
          [attr.aria-describedby]="describedBy()"
          class="w-full rounded-md border border-zinc-500 bg-zinc-900 px-3 py-2 text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        ></textarea>
        <p [id]="counterId()" class="text-sm text-zinc-400">{{ length() }}/{{ maxLength }}</p>
        @if (error(); as message) {
          <p [id]="errorId()" class="text-sm text-red-300">{{ message }}</p>
        }
      </div>
      <div class="flex flex-wrap gap-3">
        <button
          type="submit"
          [attr.aria-busy]="commentForm().submitting()"
          class="cursor-pointer rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          {{ mode() === 'edit' ? 'Enregistrer' : 'Publier' }}
        </button>
        @if (mode() === 'edit') {
          <button
            type="button"
            (click)="cancelled.emit()"
            class="cursor-pointer rounded-lg border border-zinc-700 bg-zinc-800 px-4 py-2 text-sm font-bold text-white hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Annuler
          </button>
        }
      </div>
    </form>
  `,
})
export class CommentForm {
  /** Préfixe des identifiants : les formulaires de création et d'édition coexistent. */
  readonly idPrefix = input.required<string>();
  readonly mode = input<'create' | 'edit'>('create');
  readonly initial = input<CommentDraft>(EMPTY_DRAFT);
  /** `true` quand le commentaire est enregistré ; le brouillon est gardé sinon. */
  readonly save = input.required<(input: CreateCommentInput) => Promise<boolean>>();
  readonly cancelled = output();

  protected readonly maxLength = MAX_LENGTH;

  private readonly draft = linkedSignal<CommentDraft>(() => this.initial());
  protected readonly commentForm = form(
    this.draft,
    (path) => {
      validateStandardSchema(path.body, CommentBodySchema);
    },
    { submission: { action: () => this.submit(), onInvalid: focusFirstInvalidField } },
  );

  protected readonly fieldId = computed(() => `${this.idPrefix()}-body`);
  protected readonly counterId = computed(() => `${this.idPrefix()}-counter`);
  protected readonly errorId = computed(() => `${this.idPrefix()}-error`);
  protected readonly length = computed(() => this.draft().body.length);
  protected readonly error = computed(() => {
    const state = this.commentForm.body();
    return state.touched() ? (state.errors()[0]?.message ?? null) : null;
  });
  protected readonly describedBy = computed(() =>
    this.error() === null ? this.counterId() : `${this.counterId()} ${this.errorId()}`,
  );

  constructor() {
    // Le formulaire d'édition est chargé en différé : c'est lui qui prend le focus une fois rendu.
    afterNextRender(() => {
      if (this.mode() === 'edit') this.focus();
    });
  }

  private focus(): void {
    this.commentForm.body().focusBoundControl();
  }

  // La fiche se ferme sur un Échap remonté : on le retient tant qu'une saisie serait perdue.
  protected onEscape(event: Event): void {
    if (this.mode() === 'edit') {
      event.stopPropagation();
      this.cancelled.emit();
    } else if (this.draft().body !== '') {
      event.stopPropagation();
    }
  }

  private async submit(): Promise<void> {
    if (!(await this.save()(CreateCommentSchema.parse(this.draft())))) return;
    if (this.mode() === 'create') this.commentForm().reset({ ...EMPTY_DRAFT });
  }
}
