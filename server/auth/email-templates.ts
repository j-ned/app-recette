interface EmailContent {
  readonly subject: string;
  readonly text: string;
  readonly html: string;
}

const HTML_ENTITIES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ENTITIES[char] ?? char);
}

export function verificationEmail({
  name,
  url,
}: {
  readonly name: string;
  readonly url: string;
}): EmailContent {
  const safeName = escapeHtml(name);
  const safeUrl = escapeHtml(url);
  return {
    subject: 'Confirmez votre adresse email',
    text: `Bonjour ${name},\n\nConfirmez votre adresse email en ouvrant ce lien :\n${url}\n\nSi vous n'avez pas créé de compte, ignorez ce message.`,
    html: `<p>Bonjour ${safeName},</p><p><a href="${safeUrl}">Confirmer mon adresse email</a></p><p>Si vous n'avez pas créé de compte, ignorez ce message.</p>`,
  };
}
