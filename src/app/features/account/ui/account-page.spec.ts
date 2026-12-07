import { isInaccessible, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { aSessionBody } from '../../auth/testing/session-body.builder';
import { openAccountApp } from '../testing/account-app.harness';
import { aDeviceSession } from '../testing/device-session.builder';
import { aPasswordAccount } from '../testing/linked-account.builder';
import { deviceSessions, linkedAccounts } from '../testing/security-http';
import { spriteIconsIn } from '../../../shared/ui/icon/testing/sprite-icons';
import { aGroupSummary, groupsList } from '../../groups/testing/groups-http';
import { conversationsArrival } from '../../messages/testing/messages-http';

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

  describe('en-tête du compte', () => {
    const documentOrder = (root: HTMLElement, element: Element): number =>
      Array.from(root.querySelectorAll('*')).indexOf(element);
    const innermostWithText = (root: HTMLElement, text: string): Element => {
      const element = Array.from(root.querySelectorAll('*'))
        .filter((candidate) => candidate.textContent.replace(/\s+/g, ' ').trim() === text)
        .at(-1);
      if (element === undefined) throw new Error(`aucun élément « ${text} »`);
      return element;
    };

    it('présente entre le titre et les rubriques le nom du membre et le mois de son inscription à l’heure de Paris', async () => {
      const { main, view, root } = await openAccountApp(
        '/compte/informations',
        aSessionBody({ name: 'Ana Lefèvre', createdAt: '2026-02-28T23:30:00.000Z' }),
      );

      const positions = [
        main().getByRole('heading', { level: 1, name: 'Mon compte' }),
        innermostWithText(view.getByRole('main'), 'Ana Lefèvre'),
        innermostWithText(view.getByRole('main'), 'Membre depuis mars 2026'),
        main().getByRole('navigation', { name: 'Rubriques du compte' }),
      ].map((element) => documentOrder(root, element));

      expect(positions.every((position) => position >= 0)).toBe(true);
      expect(positions).toEqual([...positions].sort((a, b) => a - b));
    });

    it.each([
      ['Ana Lefèvre', 'AL'],
      ['ana', 'A'],
      ['Marie Anne Dupont', 'MD'],
    ])(
      'montre les initiales de « %s » dans une pastille absente de l’arbre d’accessibilité',
      async (name, initials) => {
        const { main } = await openAccountApp('/compte/favoris', aSessionBody({ name }));

        const badge = main().getByText(initials);

        expect(isInaccessible(badge)).toBe(true);
      },
    );

    it.each([
      [
        'hébergée',
        'https://recetteflix.test/photos/avatars/0b9c6c1e-3f0a-4c5e-9a1b-000000000001.webp',
      ],
      ['Google', 'https://lh3.googleusercontent.com/a/photo-de-ana=s96-c'],
    ])(
      'montre la photo de profil %s sous un texte alternatif au nom du membre, à la place des initiales',
      async (_origine, photo) => {
        const { main } = await openAccountApp(
          '/compte/favoris',
          aSessionBody({ name: 'Ana Lefèvre', image: photo }),
        );

        const image = main().getByRole('img', { name: 'Photo de profil de Ana Lefèvre' });

        expect(image.getAttribute('src')).toBe(photo);
        expect(main().queryByText('AL')).toBeNull();
      },
    );
  });

  it('affiche le lien Administration aux admins, vers /admin, avec son icône décorative', async () => {
    const { main } = await openAccountApp(
      '/compte/informations',
      aSessionBody({ role: 'admin', twoFactorEnabled: true }),
    );
    const nav = within(main().getByRole('navigation', { name: 'Rubriques du compte' }));

    const admin = nav.getByRole('link', { name: 'Administration' });

    expect(nav.getAllByRole('link').map((link) => link.textContent.trim())).toEqual([
      'Informations',
      'Sécurité',
      'Mes recettes',
      'Mes favoris',
      'Mes groupes',
      'Messages',
      'Administration',
    ]);
    expect(admin.getAttribute('href')).toBe('/admin');
    expect(spriteIconsIn(admin)).toEqual(['user-gear']);
    expect(
      Array.from(admin.querySelectorAll('svg')).map((icon) => icon.getAttribute('aria-hidden')),
    ).toEqual(['true']);
  });

  it('accompagne chaque rubrique d’une icône décorative sans changer le nom des liens', async () => {
    const { main } = await openAccountApp('/compte/informations');
    const nav = within(main().getByRole('navigation', { name: 'Rubriques du compte' }));

    const links = [
      'Informations',
      'Sécurité',
      'Mes recettes',
      'Mes favoris',
      'Mes groupes',
      'Messages',
    ].map((name) => nav.getByRole('link', { name }));

    expect(nav.getAllByRole('link')).toHaveLength(6);
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/compte/informations',
      '/compte/securite',
      '/compte/recettes',
      '/compte/favoris',
      '/groupes',
      '/messages',
    ]);
    expect(
      links.map((link) =>
        Array.from(link.querySelectorAll('svg')).map((icon) => icon.getAttribute('aria-hidden')),
      ),
    ).toEqual([['true'], ['true'], ['true'], ['true'], ['true'], ['true']]);
  });

  it('mène à Mes groupes depuis la rubrique du compte, avec son icône', async () => {
    const { main, router, respond } = await openAccountApp('/compte/informations');
    const nav = within(main().getByRole('navigation', { name: 'Rubriques du compte' }));
    const groups = nav.getByRole('link', { name: 'Mes groupes' });
    expect(spriteIconsIn(groups)).toEqual(['users-three']);

    await userEvent.click(groups);
    await respond(groupsList([aGroupSummary()]));

    expect(router.url).toBe('/groupes');
    expect(main().getByRole('heading', { level: 1, name: 'Mes groupes' })).toBeTruthy();
  });

  it('mène à Messages depuis la rubrique du compte, avec son icône', async () => {
    const { main, router, respond } = await openAccountApp('/compte/informations');
    const nav = within(main().getByRole('navigation', { name: 'Rubriques du compte' }));
    const messages = nav.getByRole('link', { name: 'Messages' });
    expect(spriteIconsIn(messages)).toEqual(['chat-circle']);

    await userEvent.click(messages);
    await respond(conversationsArrival([]));

    expect(router.url).toBe('/messages');
    expect(main().getByRole('heading', { level: 1, name: 'Messages' })).toBeTruthy();
  });
});
