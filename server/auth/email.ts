import type { ServerEnv } from '../env.js';

export interface EmailMessage {
  readonly to: string;
  readonly subject: string;
  readonly text: string;
  readonly html: string;
}

export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
}

/** L'email n'est pas parti ; le message ne cite jamais la clé du fournisseur. */
export class EmailDeliveryError extends Error {
  override readonly name = 'EmailDeliveryError';
}

/** Étage local sans fournisseur : le lien s'affiche sur la sortie du serveur. */
class DevLogEmailSender implements EmailSender {
  send(message: EmailMessage): Promise<void> {
    console.info(`Email (non envoyé) à ${message.to} — ${message.subject}\n${message.text}`);
    return Promise.resolve();
  }
}

const RESEND_EMAILS_URL = 'https://api.resend.com/emails';
const RESEND_TIMEOUT_MS = 10_000;

export function createResendEmailSender({
  apiKey,
  from,
  fetch,
}: NonNullable<ServerEnv['resend']> & { readonly fetch: typeof globalThis.fetch }): EmailSender {
  return {
    async send({ to, subject, html, text }) {
      // Sans délai, un Resend muet bloquerait la requête d'auth jusqu'au timeout de la fonction.
      const abort = new AbortController();
      const timer = setTimeout(() => {
        abort.abort();
      }, RESEND_TIMEOUT_MS);
      const response = await fetch(RESEND_EMAILS_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to, subject, html, text }),
        signal: abort.signal,
      })
        .catch((cause: unknown) => {
          throw new EmailDeliveryError('Resend injoignable', { cause });
        })
        .finally(() => {
          clearTimeout(timer);
        });
      if (!response.ok) {
        throw new EmailDeliveryError(`Resend a refusé l'email (HTTP ${String(response.status)})`);
      }
    },
  };
}

export function emailSenderFor(
  env: Pick<ServerEnv, 'stage' | 'resend'>,
  fetch: typeof globalThis.fetch,
): EmailSender {
  if (env.resend) return createResendEmailSender({ ...env.resend, fetch });
  // Les liens d'email portent des jetons d'accès : jamais dans les journaux d'un étage déployé.
  if (env.stage !== 'local') throw new Error(`RESEND_API_KEY requis en ${env.stage}`);
  return new DevLogEmailSender();
}
