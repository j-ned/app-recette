import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { aSessionBody } from '../../auth/testing/session-body.builder';
import { openAccountApp } from '../testing/account-app.harness';
import { aDeviceSession } from '../testing/device-session.builder';
import { aPasswordAccount } from '../testing/linked-account.builder';
import { deviceSessions, linkedAccounts } from '../testing/security-http';

const SIGN_OUT = { method: 'POST', url: '/api/auth/sign-out' };

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;

describe('AccountPage — /compte', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('envoie un visiteur se connecter en gardant l’adresse demandée comme intention', async () => {
    const { router } = await openAccountApp('/compte/securite', null);

    expect(router.url).toBe('/connexion?returnUrl=%2Fcompte%2Fsecurite');
  });

  it('ramène le visiteur à l’adresse demandée une fois connecté', async () => {
    const { router, signInAs } = await openAccountApp('/compte/securite', null);

    await signInAs(aSessionBody(), [
      linkedAccounts([aPasswordAccount()]),
      deviceSessions([aDeviceSession()]),
    ]);

    expect(router.url).toBe('/compte/securite');
  });

  it('ouvre la rubrique Informations à l’arrivée sur /compte', async () => {
    const { navigation, router, main } = await openAccountApp('/compte');

    expect(navigation).toBe('arrivé');
    expect(router.url).toBe('/compte/informations');
    expect(
      main()
        .getAllByRole('heading', { level: 1 })
        .map((h) => h.textContent.trim()),
    ).toEqual(['Mon compte']);
  });

  it('marque la rubrique active dans la navigation du compte, et elle seule', async () => {
    const { main } = await openAccountApp('/compte/informations');

    const nav = within(main().getByRole('navigation', { name: 'Rubriques du compte' }));
    const links = nav.getAllByRole('link');
    const current = links.filter((link) => link.getAttribute('aria-current') === 'page');

    expect(current.map((link) => link.textContent.trim())).toEqual(['Informations']);
    expect(current.map((link) => link.getAttribute('href'))).toEqual(['/compte/informations']);
  });

  it('expose une seule région main, banner et contentinfo', async () => {
    const { view, router } = await openAccountApp('/compte/informations');

    expect(router.url).toBe('/compte/informations');
    expect(view.getAllByRole('main')).toHaveLength(1);
    expect(view.getAllByRole('banner')).toHaveLength(1);
    expect(view.getAllByRole('contentinfo')).toHaveLength(1);
  });

  it.each(['/compte', '/compte/informations'])(
    'place le focus sur le titre de la rubrique à l’arrivée par %s',
    async (url: string) => {
      const { main } = await openAccountApp(url);

      expect(document.activeElement).toBe(
        main().getByRole('heading', { level: 2, name: 'Informations' }),
      );
    },
  );

  it('place le focus sur le titre de la section Sécurité à l’arrivée par /compte/securite', async () => {
    const { main } = await openAccountApp('/compte/securite', aSessionBody(), [
      linkedAccounts([aPasswordAccount()]),
      deviceSessions([aDeviceSession()]),
    ]);

    const heading = main().getByRole('heading', { level: 2, name: 'Sécurité' });
    expect(main().getByRole('region', { name: 'Sécurité' }).contains(heading)).toBe(true);
    expect(document.activeElement).toBe(heading);
  });

  it('donne le focus d’arrivée sans faire défiler la page sous la barre fixe', async () => {
    const focus = vi.spyOn(HTMLElement.prototype, 'focus');

    const { main } = await openAccountApp('/compte/informations');

    const heading = main().getByRole('heading', { level: 2, name: 'Informations' });
    const headingCalls = focus.mock.calls.filter((_args, i) => focus.mock.contexts[i] === heading);
    expect(headingCalls).toEqual([[{ preventScroll: true }]]);
  });

  it('quitte l’espace personnel vers la connexion après une déconnexion depuis la barre', async () => {
    const { view, httpMock, router, settle, main } = await openAccountApp('/compte/informations');

    await userEvent.click(view.getByRole('button', { name: 'Se déconnecter' }));
    httpMock.expectOne(SIGN_OUT).flush({ success: true });
    await settle();

    expect(router.url).toBe('/connexion?returnUrl=%2Fcompte');
    expect(await main().findByRole('heading', { level: 1, name: 'Connexion' })).toBeTruthy();
  });

  it('ne présente aucune violation WCAG 2.2 AA détectable par axe sur /compte/informations', async () => {
    const { navigation, router, root } = await openAccountApp(
      '/compte/informations',
      aSessionBody(),
    );

    const results = await axe.run(root, AXE_OPTIONS);

    expect(navigation).toBe('arrivé');
    expect(router.url).toBe('/compte/informations');
    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});
