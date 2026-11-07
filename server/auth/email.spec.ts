import { afterEach, assert, describe, expect, it, vi } from 'vitest';
import {
  createResendEmailSender,
  EmailDeliveryError,
  emailSenderFor,
  type EmailMessage,
} from './email.js';

const API_KEY = 're_cle_factice_0123456789abcdef';
const FROM = 'RecetteFlix <noreply@recette.example>';

const anEmailMessage = (overrides: Partial<EmailMessage> = {}): EmailMessage => ({
  to: 'ana@famille.example',
  subject: 'Votre lien de connexion',
  text: 'Ouvrez https://recette.example/api/auth/magic-link/verify?token=t',
  html: '<p><a href="https://recette.example/api/auth/magic-link/verify?token=t">Ouvrir</a></p>',
  ...overrides,
});

/** Réseau sortant doublé : chaque appel est relu comme la requête qu'aurait reçue Resend. */
function resendReplying(reply: () => Response | Promise<Response>) {
  const requests: Request[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    requests.push(new Request(input, init));
    return reply();
  };
  return { fetch, requests };
}

const resendAccepting = () =>
  resendReplying(() => Response.json({ id: '4ef9a417-02e9-4d39-ad75-9611e0fcc33c' }));

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => assert.fail('l’envoi aurait dû échouer'),
    (error: unknown) => error,
  );
}

describe('createResendEmailSender', () => {
  it('envoie l’email par l’API Resend, clé en Bearer, avec l’expéditeur configuré', async () => {
    const resend = resendAccepting();
    const sender = createResendEmailSender({ apiKey: API_KEY, from: FROM, fetch: resend.fetch });
    const message = anEmailMessage();

    await sender.send(message);

    expect(resend.requests).toHaveLength(1);
    const [request] = resend.requests;
    assert(request);
    expect(request.method).toBe('POST');
    expect(request.url).toBe('https://api.resend.com/emails');
    expect(request.headers.get('authorization')).toBe(`Bearer ${API_KEY}`);
    expect(request.headers.get('content-type')).toContain('application/json');
    expect(await request.json()).toEqual({
      from: FROM,
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
    });
  });

  it('résout sans erreur quand Resend accepte l’email', async () => {
    const resend = resendAccepting();
    const sender = createResendEmailSender({ apiKey: API_KEY, from: FROM, fetch: resend.fetch });

    await expect(sender.send(anEmailMessage())).resolves.toBeUndefined();
  });

  it.each([[401], [403], [422], [429], [500]])(
    'lève EmailDeliveryError sans citer la clé quand Resend répond %i',
    async (status) => {
      const resend = resendReplying(() =>
        Response.json({ name: 'error', message: 'refusé' }, { status }),
      );
      const sender = createResendEmailSender({ apiKey: API_KEY, from: FROM, fetch: resend.fetch });

      const error = await rejectionOf(sender.send(anEmailMessage()));

      assert(error instanceof EmailDeliveryError, 'EmailDeliveryError attendue');
      expect(error.message).not.toContain(API_KEY);
      expect(resend.requests).toHaveLength(1);
    },
  );

  it('lève EmailDeliveryError en gardant l’erreur réseau pour cause, sans citer la clé', async () => {
    const networkError = new TypeError('fetch failed');
    const resend = resendReplying(() => Promise.reject(networkError));
    const sender = createResendEmailSender({ apiKey: API_KEY, from: FROM, fetch: resend.fetch });

    const error = await rejectionOf(sender.send(anEmailMessage()));

    assert(error instanceof EmailDeliveryError, 'EmailDeliveryError attendue');
    expect(error.cause).toBe(networkError);
    expect(error.message).not.toContain(API_KEY);
  });

  describe('quand Resend ne répond pas', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    /** Ne répond jamais : seule l'annulation de la requête peut conclure. */
    const resendHanging = () => {
      const signals: AbortSignal[] = [];
      const fetch: typeof globalThis.fetch = (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          assert(signal, 'la requête vers Resend doit être annulable');
          signals.push(signal);
          signal.addEventListener('abort', () => {
            reject(new DOMException('requête annulée', 'AbortError'));
          });
        });
      return { fetch, signals };
    };

    it('abandonne l’envoi après 10 secondes avec EmailDeliveryError', async () => {
      vi.useFakeTimers();
      const resend = resendHanging();
      const sender = createResendEmailSender({ apiKey: API_KEY, from: FROM, fetch: resend.fetch });

      const outcome = rejectionOf(sender.send(anEmailMessage()));
      await vi.advanceTimersByTimeAsync(10_000);

      const error = await outcome;
      assert(error instanceof EmailDeliveryError, 'EmailDeliveryError attendue');
      expect(resend.signals[0]?.aborted).toBe(true);
      expect(error.message).not.toContain(API_KEY);
    });

    it('n’abandonne pas un envoi encore dans le délai', async () => {
      vi.useFakeTimers();
      const resend = resendHanging();
      const sender = createResendEmailSender({ apiKey: API_KEY, from: FROM, fetch: resend.fetch });

      void rejectionOf(sender.send(anEmailMessage()));
      await vi.advanceTimersByTimeAsync(9_999);

      expect(resend.signals[0]?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
    });
  });
});

describe('emailSenderFor', () => {
  it.each(['local', 'preview', 'production'] as const)(
    'envoie par Resend en %s dès que la clé est configurée',
    async (stage) => {
      const resend = resendAccepting();
      const sender = emailSenderFor(
        { stage, resend: { apiKey: API_KEY, from: FROM } },
        resend.fetch,
      );

      await sender.send(anEmailMessage());

      expect(resend.requests.map((request) => request.url)).toEqual([
        'https://api.resend.com/emails',
      ]);
    },
  );

  it('n’appelle aucun réseau en local sans clé : le lien reste sur la sortie du serveur', async () => {
    const resend = resendAccepting();
    const sender = emailSenderFor({ stage: 'local', resend: undefined }, resend.fetch);

    await sender.send(anEmailMessage());

    expect(resend.requests).toEqual([]);
  });

  it.each(['preview', 'production'] as const)(
    'refuse en %s un expéditeur sans fournisseur, qui journaliserait des liens porteurs de jetons',
    (stage) => {
      const resend = resendAccepting();

      expect(() => emailSenderFor({ stage, resend: undefined }, resend.fetch)).toThrow(
        /RESEND_API_KEY/,
      );
    },
  );
});
