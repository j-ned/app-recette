import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { openAuthPage } from '../../auth/testing/auth-page.harness';

const CONTACT = 'contact@nedellec-julien.fr';

describe('Pages légales', () => {
  it.each([
    ['/cgu', 'Conditions générales d’utilisation'],
    ['/confidentialite', 'Politique de confidentialité'],
    ['/mentions-legales', 'Mentions légales'],
  ])('%s s’ouvre sans compte, titrée « %s »', async (url, heading) => {
    const { navigation, view, router } = await openAuthPage(url);

    expect(navigation).toBe('arrivé');
    expect(router.url).toBe(url);
    expect(document.activeElement).toBe(view.getByRole('heading', { level: 1, name: heading }));
    expect(TestBed.inject(Title).getTitle()).toBe(`${heading} | RecetteFlix`);
  });

  it.each(['/cgu', '/confidentialite', '/mentions-legales'])(
    '%s donne l’adresse de contact',
    async (url) => {
      const { view } = await openAuthPage(url);

      expect(
        view.getAllByRole('link', { name: CONTACT }).map((link) => link.getAttribute('href')),
      ).toContain(`mailto:${CONTACT}`);
    },
  );

  it('la politique de confidentialité cite chaque sous-traitant, la durée des messages et la suppression du compte', async () => {
    const { view } = await openAuthPage('/confidentialite');

    const text = document.body.textContent.replace(/\s+/g, ' ');
    expect(
      ['Cloudflare', 'Resend', 'Google', 'un an'].filter((fact) => !text.includes(fact)),
    ).toEqual([]);
    expect(view.getByRole('link', { name: 'Sécurité du compte' }).getAttribute('href')).toBe(
      '/compte/securite',
    );
  });

  it('les mentions légales nomment l’éditeur, le directeur de la publication et l’hébergement', async () => {
    await openAuthPage('/mentions-legales');

    const text = document.body.textContent;
    expect(
      [
        /Éditeur\s*Julien Nédellec/,
        /Directeur de la publication\s*Julien Nédellec/,
        /Hébergement/,
        /Cloudflare/,
      ].filter((fact) => !fact.test(text)),
    ).toEqual([]);
  });

  it('les mentions légales renvoient aux CGU et à la politique de confidentialité', async () => {
    const { view } = await openAuthPage('/mentions-legales');

    expect(
      [
        view.getByRole('link', { name: 'conditions générales d’utilisation' }),
        view.getByRole('link', { name: 'politique de confidentialité' }),
      ].map((link) => link.getAttribute('href')),
    ).toEqual(['/cgu', '/confidentialite']);
  });

  it.each(['/cgu', '/confidentialite'])('%s renvoie aux mentions légales', async (url) => {
    const { view } = await openAuthPage(url);

    expect(view.getByRole('link', { name: 'mentions légales' }).getAttribute('href')).toBe(
      '/mentions-legales',
    );
  });
});
