import { describe, expect, it } from 'vitest';
import {
  emailChangeConfirmationEmail,
  magicLinkEmail,
  passwordResetEmail,
  verificationEmail,
} from './email-templates.js';

const hostileUrl =
  'https://recette.example/api/auth/verify-email?token=a.b&callbackURL=%2F"><script>alert(1)</script>';

describe('verificationEmail', () => {
  it('invite à ignorer le message sans supposer une inscription, car il sert aussi à une nouvelle adresse', () => {
    const { text, html } = verificationEmail({
      url: 'https://recette.example/api/auth/verify-email?token=a.b',
    });

    const neutral = "Si vous n'êtes pas à l'origine de cette demande, ignorez ce message.";
    expect(text).toContain(neutral);
    expect(html).toContain(neutral);
  });

  it('échappe l’URL dans le HTML pour qu’elle ne puisse pas sortir de l’attribut', () => {
    const { html } = verificationEmail({ url: hostileUrl });

    expect(html).toContain(
      'https://recette.example/api/auth/verify-email?token=a.b&amp;callbackURL=%2F&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;',
    );
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('"><');
  });

  it('porte le lien tel quel dans la version texte', () => {
    const url = 'https://recette.example/api/auth/verify-email?token=a.b&callbackURL=%2F';

    const { text } = verificationEmail({ url });

    expect(text).toContain(url);
  });
});

const linkTemplates = [
  {
    template: 'magicLinkEmail',
    render: (url: string) => magicLinkEmail({ url }),
    hostileUrl:
      'https://recette.example/api/auth/magic-link/verify?token=a.b&callbackURL=%2F"><script>alert(1)</script>',
    escapedUrl:
      'https://recette.example/api/auth/magic-link/verify?token=a.b&amp;callbackURL=%2F&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;',
    plainUrl: 'https://recette.example/api/auth/magic-link/verify?token=a.b&callbackURL=%2F',
  },
  {
    template: 'passwordResetEmail',
    render: (url: string) => passwordResetEmail({ url }),
    hostileUrl:
      'https://recette.example/api/auth/reset-password/t?callbackURL=%2F"><script>alert(1)</script>',
    escapedUrl:
      'https://recette.example/api/auth/reset-password/t?callbackURL=%2F&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;',
    plainUrl:
      'https://recette.example/api/auth/reset-password/t?callbackURL=%2Freinitialiser-mot-de-passe',
  },
  {
    template: 'emailChangeConfirmationEmail',
    render: (url: string) => emailChangeConfirmationEmail({ url }),
    hostileUrl:
      'https://recette.example/api/auth/verify-email?token=c.d&callbackURL=%2F"><script>alert(1)</script>',
    escapedUrl:
      'https://recette.example/api/auth/verify-email?token=c.d&amp;callbackURL=%2F&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;',
    plainUrl:
      'https://recette.example/api/auth/verify-email?token=c.d&callbackURL=%2Fcompte%2Fsecurite',
  },
];

describe.each(linkTemplates)('$template', ({ render, hostileUrl, escapedUrl, plainUrl }) => {
  it('échappe l’URL dans le HTML pour qu’elle ne puisse pas sortir de l’attribut', () => {
    const { html } = render(hostileUrl);

    expect(html).toContain(escapedUrl);
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('"><');
  });

  it('porte le lien tel quel dans la version texte', () => {
    const { text } = render(plainUrl);

    expect(text).toContain(plainUrl);
  });
});
