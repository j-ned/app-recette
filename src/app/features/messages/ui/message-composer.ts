import { Component, computed, input, signal } from '@angular/core';
import { FormField, FormRoot, form, validateStandardSchema } from '@angular/forms/signals';
import {
  MessageBodySchema,
  type SendMessageInput,
  SendMessageSchema,
} from '../../../core/models/message.model';
import { focusFirstInvalidField } from '../../auth/ui/auth-form-rules';

const BODY_MAX = 1000;
const SENT_STATUS = 'Message envoyé.';

@Component({
  selector: 'app-message-composer',
  imports: [FormRoot, FormField],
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
  `,
})
export class MessageComposer {
  /** `true` quand le message est enregistré ; le brouillon est gardé sinon. */
  readonly send = input.required<(input: SendMessageInput) => Promise<boolean>>();

  protected readonly bodyMax = BODY_MAX;

  private readonly draft = signal({ body: '' });
  protected readonly messageForm = form(
    this.draft,
    (path) => {
      validateStandardSchema(path.body, MessageBodySchema);
    },
    { submission: { action: () => this.submit(), onInvalid: focusFirstInvalidField } },
  );
  protected readonly status = signal('');

  // Unités UTF-16, comme la borne du serveur : un émoji compte pour deux.
  protected readonly length = computed(() => this.draft().body.length);
  protected readonly error = computed(() => {
    const state = this.messageForm.body();
    return state.touched() ? (state.errors()[0]?.message ?? null) : null;
  });
  protected readonly describedBy = computed(() =>
    this.error() === null ? 'message-counter' : 'message-counter message-error',
  );

  private async submit(): Promise<void> {
    this.status.set('');
    const sent = await this.send()(SendMessageSchema.parse({ body: this.draft().body }));
    if (!sent) return;
    this.messageForm().reset({ body: '' });
    this.status.set(SENT_STATUS);
    this.messageForm.body().focusBoundControl();
  }
}
