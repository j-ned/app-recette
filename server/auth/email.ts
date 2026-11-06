export interface EmailMessage {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html: string;
}

export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
}

/** Étage local sans fournisseur : le lien s'affiche sur la sortie du serveur. */
export class DevLogEmailSender implements EmailSender {
  send(message: EmailMessage): Promise<void> {
    console.info(`Email (non envoyé) à ${message.to} — ${message.subject}\n${message.text}`);
    return Promise.resolve();
  }
}
