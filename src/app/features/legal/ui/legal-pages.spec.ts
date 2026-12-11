import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { openAuthPage } from '../../auth/testing/auth-page.harness';

const CONTACT = 'contact@nedellec-julien.fr';

describe('Pages légales', () => {
  it.each([
    ['/cgu', 'Conditions générales d’utilisation'],
    ['/confidentialite', 'Politique de confidentialité'],
  ])('%s s’ouvre sans compte, titrée « %s »', async (url, heading) => {
    const { navigation, view, router } = await openAuthPage(url);

    expect(navigation).toBe('arrivé');
    expect(router.url).toBe(url);
    expect(document.activeElement).toBe(view.getByRole('heading', { level: 1, name: heading }));
    expect(TestBed.inject(Title).getTitle()).toBe(`${heading} | RecetteFlix`);
  });

  it.each(['/cgu', '/confidentialite'])('%s donne l’adresse de contact', async (url) => {
    const { view } = await openAuthPage(url);

    expect(
      view.getAllByRole('link', { name: CONTACT }).map((link) => link.getAttribute('href')),
    ).toContain(`mailto:${CONTACT}`);
  });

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
});
