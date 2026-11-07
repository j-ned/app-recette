import type { EmailMessage, EmailSender } from '../auth/email.js';

export class RecordingEmailSender implements EmailSender {
  readonly #sent: EmailMessage[] = [];

  get sent(): readonly EmailMessage[] {
    return this.#sent;
  }

  send(message: EmailMessage): Promise<void> {
    this.#sent.push(message);
    return Promise.resolve();
  }
}
