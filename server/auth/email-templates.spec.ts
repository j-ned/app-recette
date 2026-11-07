import { describe, expect, it } from 'vitest';
import { magicLinkEmail, passwordResetEmail, verificationEmail } from './email-templates';

const hostileUrl =
  'https://recette.example/api/auth/verify-email?token=a.b&callbackURL=%2F"><script>alert(1)</script>';

describe('verificationEmail', () => {
  it('échappe l’URL dans le HTML pour qu’elle ne puisse pas sortir de l’attribut', () => {
    const { html } = verificationEmail({ name: 'Ana', url: hostileUrl });

    expect(html).toContain(
      'https://recette.example/api/auth/verify-email?token=a.b&amp;callbackURL=%2F&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;',
    );
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('"><');
  });

  it('échappe le nom saisi à l’inscription, qui est contrôlé par l’inscrivant', () => {
    const { html } = verificationEmail({
      name: '<a href="https://evil.example">Cliquez ici</a>',
      url: 'https://recette.example/api/auth/verify-email?token=t',
    });

    expect(html).not.toContain('<a href="https://evil.example"');
    expect(html).toContain('&lt;a href=&quot;https://evil.example&quot;&gt;Cliquez ici&lt;/a&gt;');
  });

  it('porte le lien tel quel dans la version texte', () => {
    const url = 'https://recette.example/api/auth/verify-email?token=a.b&callbackURL=%2F';

    const { text } = verificationEmail({ name: 'Ana', url });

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
    render: (url: string) => passwordResetEmail({ name: 'Ana', url }),
    hostileUrl:
      'https://recette.example/api/auth/reset-password/t?callbackURL=%2F"><script>alert(1)</script>',
    escapedUrl:
      'https://recette.example/api/auth/reset-password/t?callbackURL=%2F&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;',
    plainUrl:
      'https://recette.example/api/auth/reset-password/t?callbackURL=%2Freinitialiser-mot-de-passe',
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

describe('passwordResetEmail', () => {
  it('échappe le nom du compte, saisi par l’inscrivant', () => {
    const { html } = passwordResetEmail({
      name: '<a href="https://evil.example">Cliquez ici</a>',
      url: 'https://recette.example/api/auth/reset-password/t?callbackURL=%2F',
    });

    expect(html).not.toContain('<a href="https://evil.example"');
    expect(html).toContain('&lt;a href=&quot;https://evil.example&quot;&gt;Cliquez ici&lt;/a&gt;');
  });
});
