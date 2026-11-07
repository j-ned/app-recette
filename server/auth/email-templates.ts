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

/**
 * Le nom saisi à l'inscription n'apparaît jamais : l'email part vers une adresse choisie par un
 * tiers, et y glisser un texte libre ferait de l'app un relais d'hameçonnage.
 */
export function verificationEmail({ url }: { readonly url: string }): EmailContent {
  const safeUrl = escapeHtml(url);
  return {
    subject: 'Confirmez votre adresse email',
    text: `Bonjour,\n\nConfirmez votre adresse email en ouvrant ce lien :\n${url}\n\nSi vous n'avez pas créé de compte, ignorez ce message.`,
    html: `<p>Bonjour,</p><p><a href="${safeUrl}">Confirmer mon adresse email</a></p><p>Si vous n'avez pas créé de compte, ignorez ce message.</p>`,
  };
}

export function magicLinkEmail({ url }: { readonly url: string }): EmailContent {
  const safeUrl = escapeHtml(url);
  return {
    subject: 'Votre lien de connexion',
    text: `Bonjour,\n\nConnectez-vous en ouvrant ce lien, valable 10 minutes et une seule fois :\n${url}\n\nSi vous n'avez pas demandé à vous connecter, ignorez ce message.`,
    html: `<p>Bonjour,</p><p><a href="${safeUrl}">Me connecter</a></p><p>Ce lien est valable 10 minutes et une seule fois. Si vous n'avez pas demandé à vous connecter, ignorez ce message.</p>`,
  };
}

export function passwordResetEmail({ url }: { readonly url: string }): EmailContent {
  const safeUrl = escapeHtml(url);
  return {
    subject: 'Réinitialisez votre mot de passe',
    text: `Bonjour,\n\nChoisissez un nouveau mot de passe en ouvrant ce lien :\n${url}\n\nSi vous n'avez pas demandé de réinitialisation, ignorez ce message : votre mot de passe reste inchangé.`,
    html: `<p>Bonjour,</p><p><a href="${safeUrl}">Choisir un nouveau mot de passe</a></p><p>Si vous n'avez pas demandé de réinitialisation, ignorez ce message : votre mot de passe reste inchangé.</p>`,
  };
}
