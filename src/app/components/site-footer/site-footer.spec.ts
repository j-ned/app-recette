import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { within } from '@testing-library/angular';
import axe from 'axe-core';
import { AuthGateway } from '../../features/auth/domain/auth.gateway';
import { HttpAuthGateway } from '../../features/auth/infra/http-auth.gateway';
import { answerSession } from '../../features/auth/testing/auth-page.harness';
import { aSessionBody } from '../../features/auth/testing/session-body.builder';
import { SiteFooter } from './site-footer';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;

async function renderFooter(session: object | null) {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: AuthGateway, useClass: HttpAuthGateway },
    ],
  });
  const fixture = TestBed.createComponent(SiteFooter);
  await answerSession(TestBed.inject(HttpTestingController), session);
  await fixture.whenStable();
  const host = fixture.nativeElement as HTMLElement;
  return { host, footer: within(host) };
}

function hrefOf(link: HTMLElement): string | null {
  return link.getAttribute('href');
}

describe('SiteFooter', () => {
  it('mène au catalogue et à la proposition de recette', async () => {
    const { footer } = await renderFooter(null);

    expect(hrefOf(footer.getByRole('link', { name: 'Toutes les recettes' }))).toBe('/');
    expect(hrefOf(footer.getByRole('link', { name: 'Proposer une recette' }))).toBe(
      '/recettes/nouvelle',
    );
  });

  it('invite un visiteur à se connecter ou créer un compte, sans liens d’espace perso', async () => {
    const { footer } = await renderFooter(null);

    expect(hrefOf(footer.getByRole('link', { name: 'Se connecter' }))).toBe('/connexion');
    expect(hrefOf(footer.getByRole('link', { name: 'Créer un compte' }))).toBe('/inscription');
    expect(footer.queryByRole('link', { name: 'Mes favoris' })).toBeNull();
  });

  it('donne à un membre connecté l’accès à son espace', async () => {
    const { footer } = await renderFooter(aSessionBody());

    expect(hrefOf(footer.getByRole('link', { name: 'Mes recettes' }))).toBe('/compte/recettes');
    expect(hrefOf(footer.getByRole('link', { name: 'Mes favoris' }))).toBe('/compte/favoris');
    expect(hrefOf(footer.getByRole('link', { name: 'Mes groupes' }))).toBe('/groupes');
    expect(hrefOf(footer.getByRole('link', { name: 'Messages' }))).toBe('/messages');
    expect(footer.queryByRole('link', { name: 'Se connecter' })).toBeNull();
  });

  it.each([
    ['un visiteur', null],
    ['un membre connecté', aSessionBody()],
  ])('mène %s aux CGU, à la confidentialité et aux mentions légales', async (_who, session) => {
    const { footer } = await renderFooter(session);

    expect(
      [
        footer.getByRole('link', { name: 'Conditions générales d’utilisation' }),
        footer.getByRole('link', { name: 'Politique de confidentialité' }),
        footer.getByRole('link', { name: 'Mentions légales' }),
      ].map(hrefOf),
    ).toEqual(['/cgu', '/confidentialite', '/mentions-legales']);
  });

  it('ne cite plus la technique interne (base de données, API)', async () => {
    const { host } = await renderFooter(null);

    expect(host.textContent).not.toMatch(/Neon|PostgreSQL|Hono|API REST/);
  });

  it('est une navigation nommée sans violation WCAG 2.2 AA', async () => {
    const { host, footer } = await renderFooter(aSessionBody());

    expect(footer.getByRole('navigation', { name: 'Plan du site' })).toBeTruthy();
    const results = await axe.run(host, AXE_OPTIONS);
    expect(results.violations).toEqual([]);
  });
});
