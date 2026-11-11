import { TestBed } from '@angular/core/testing';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import type { AdminAccount, AdminAccountPage } from '../../../core/models/admin-account.model';
import { toastStackOf } from '../../../core/notifications/testing/toast-stack';
import { openAccountApp, startAccountApp } from '../../account/testing/account-app.harness';
import { GET_SESSION, refuse } from '../../auth/testing/auth-page.harness';
import { aSessionBody } from '../../auth/testing/session-body.builder';
import { SessionStore } from '../../auth/session.store';
import {
  aBannedStatus,
  accountsPage,
  accountsQueryOf,
  anAccountPage,
  anAdminAccount,
  isAccountsRead,
  servePage,
} from '../testing/admin-http';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;

const ADMIN_SESSION = aSessionBody({ id: 'user-ana', name: 'Ana Lefèvre', role: 'admin' });

const ANA = anAdminAccount({
  id: 'user-ana',
  name: 'Ana Lefèvre',
  email: 'ana@example.com',
  createdAt: '2026-01-05T09:00:00.000Z',
  role: 'admin',
  twoFactorEnabled: true,
  activeSessions: 1,
  self: true,
  manageable: false,
});
const BOB = anAdminAccount({
  id: 'account-bob',
  name: 'Bob Martin',
  email: 'bob@example.com',
  createdAt: '2026-03-11T23:30:00.000Z',
  activeSessions: 2,
});
const CHLOE = anAdminAccount({
  id: 'account-chloe',
  name: 'Chloé Durand',
  email: 'chloe@example.com',
  status: aBannedStatus('Spam répété', '2026-11-18T10:00:00.000Z'),
});
const DENIS = anAdminAccount({
  id: 'account-denis',
  name: 'Denis Roux',
  email: 'denis@example.com',
  role: 'admin',
  manageable: false,
});
const EMMA = anAdminAccount({
  id: 'account-emma',
  name: 'Emma Petit',
  email: 'emma@example.com',
  status: aBannedStatus('Insultes', null),
});
const MEMBERS = Array.from({ length: 15 }, (_, i) =>
  anAdminAccount({
    id: `account-membre-${String(i + 1)}`,
    name: `Membre ${String(i + 1)}`,
    email: `membre${String(i + 1)}@example.com`,
  }),
);

const FIRST_PAGE = anAccountPage([ANA, BOB, CHLOE, DENIS, EMMA, ...MEMBERS], { total: 23 });
const SECOND_PAGE = anAccountPage(
  [
    anAdminAccount({ id: 'account-farid', name: 'Farid Benali', email: 'farid@example.com' }),
    anAdminAccount({ id: 'account-gaelle', name: 'Gaëlle Morin', email: 'gaelle@example.com' }),
    anAdminAccount({ id: 'account-hugo', name: 'Hugo Blanc', email: 'hugo@example.com' }),
  ],
  { total: 23, page: 2 },
);

const normalized = (element: Element): string => element.textContent.replace(/\s+/g, ' ').trim();

const isInactive = (button: HTMLElement): boolean =>
  button.hasAttribute('disabled') || button.getAttribute('aria-disabled') === 'true';

const openAdmin = async (page: AdminAccountPage = FIRST_PAGE) => {
  const app = await openAccountApp('/admin', ADMIN_SESSION, [accountsPage(page)]);
  const table = () => app.main().getByRole('table');
  const rowHeaderOf = (account: AdminAccount): HTMLElement => {
    const header = within(table())
      .getAllByRole('rowheader')
      .find((candidate) => within(candidate).queryByText(account.name) !== null);
    if (header === undefined) throw new Error(`aucune ligne pour ${account.name}`);
    return header;
  };
  const dataCellsOf = (account: AdminAccount): HTMLElement[] => {
    const row = rowHeaderOf(account).closest('tr');
    if (row === null) throw new Error(`ligne de ${account.name} hors d’un tr`);
    return Array.from(row.querySelectorAll<HTMLElement>('td'));
  };
  const cellOf = (account: AdminAccount, column: number): HTMLElement => {
    const cell = dataCellsOf(account)[column];
    if (cell === undefined)
      throw new Error(`colonne ${String(column)} absente pour ${account.name}`);
    return cell;
  };
  const accountsHeading = () => app.main().getByRole('heading', { level: 2, name: 'Comptes' });
  const pendingRead = () => app.pending(isAccountsRead);
  const noReadInFlight = () => {
    TestBed.tick();
    return app.httpMock.match(isAccountsRead);
  };
  return {
    ...app,
    table,
    rowHeaderOf,
    dataCellsOf,
    cellOf,
    accountsHeading,
    pendingRead,
    noReadInFlight,
  };
};

describe('AdminPage — /admin', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('envoie un visiteur se connecter avec /admin en retour', async () => {
    const { router } = await openAccountApp('/admin', null);

    expect(router.url).toBe('/connexion?returnUrl=%2Fadmin');
  });

  it('demande la première page sans terme de recherche à l’arrivée', async () => {
    const app = await startAccountApp('/admin', ADMIN_SESSION);

    const req = await app.pending(isAccountsRead);
    servePage(FIRST_PAGE)(req);
    await app.settle();

    expect(accountsQueryOf(req.request)).toEqual({ page: '1' });
    expect(app.router.url).toBe('/admin');
  });

  it('affiche le titre Administration et la liste des comptes de la première page', async () => {
    const { main, table, rowHeaderOf, dataCellsOf } = await openAdmin();

    expect(main().getAllByRole('heading', { level: 1 }).map(normalized)).toEqual([
      'Administration',
    ]);
    expect(main().getByRole('heading', { level: 2, name: 'Comptes' })).toBeTruthy();
    expect(main().getByRole('table', { name: 'Comptes inscrits, page 1 sur 2' })).toBe(table());
    expect(within(table()).getAllByRole('columnheader').map(normalized)).toEqual([
      'Compte',
      'Inscription',
      'Rôle',
      'État',
      'Double authentification',
      'Sessions',
    ]);
    expect(within(table()).getAllByRole('rowheader')).toHaveLength(20);
    expect(within(rowHeaderOf(BOB)).getByText('bob@example.com')).toBeTruthy();
    expect(dataCellsOf(BOB).map(normalized)).toEqual([
      '12 mars 2026',
      'Membre',
      'Actif',
      'Désactivée',
      '2 sessions actives',
    ]);
  });

  it('enveloppe le tableau dans une région défilante nommée par sa légende', async () => {
    const { main, table } = await openAdmin();

    const region = main().getByRole('region', { name: 'Comptes inscrits, page 1 sur 2' });

    expect(region.contains(table())).toBe(true);
    expect(region.getAttribute('tabindex')).toBe('0');
  });

  it('annonce le nombre de comptes', async () => {
    const { main } = await openAdmin();

    expect(normalized(main().getByRole('status'))).toBe('23 comptes');
  });

  it('cherche par nom ou email à la soumission, et repart de la première page', async () => {
    const app = await openAdmin();
    await userEvent.click(app.main().getByRole('button', { name: 'Page suivante' }));
    servePage(SECOND_PAGE)(await app.pendingRead());
    await app.settle();

    await userEvent.type(
      within(app.main().getByRole('search')).getByRole('searchbox', {
        name: 'Rechercher par nom ou email',
      }),
      'ana',
    );
    expect(app.noReadInFlight()).toEqual([]);
    await userEvent.click(
      within(app.main().getByRole('search')).getByRole('button', { name: 'Rechercher' }),
    );
    const search = await app.pendingRead();
    servePage(
      anAccountPage([
        ANA,
        anAdminAccount({
          id: 'account-jeanne',
          name: 'Jeanne Roy',
          email: 'jeanne.ana@example.com',
        }),
      ]),
    )(search);
    await app.settle();

    expect(accountsQueryOf(search.request)).toEqual({ q: 'ana', page: '1' });
    expect(normalized(app.main().getByRole('status'))).toBe('2 comptes');
    expect(within(app.table()).getAllByRole('rowheader')).toHaveLength(2);
    expect(document.activeElement).toBe(app.accountsHeading());
  });

  it('annonce qu’aucun compte ne correspond, recherche soumise par Entrée', async () => {
    const app = await openAdmin();

    await userEvent.type(
      app.main().getByRole('searchbox', { name: 'Rechercher par nom ou email' }),
      '  zoé {Enter}',
    );
    const search = await app.pendingRead();
    servePage(anAccountPage([], { total: 0 }))(search);
    await app.settle();

    expect(accountsQueryOf(search.request)).toEqual({ q: 'zoé', page: '1' });
    expect(normalized(app.main().getByRole('status'))).toBe(
      'Aucun compte ne correspond à « zoé ».',
    );
  });

  it('passe à la page suivante puis précédente, boutons inactifs aux bornes, focus sur Comptes', async () => {
    const app = await openAdmin();
    const previous = () => app.main().getByRole('button', { name: 'Page précédente' });
    const next = () => app.main().getByRole('button', { name: 'Page suivante' });
    expect(isInactive(previous())).toBe(true);
    await userEvent.click(previous());
    expect(app.noReadInFlight()).toEqual([]);

    await userEvent.click(next());
    const forward = await app.pendingRead();
    servePage(SECOND_PAGE)(forward);
    await app.settle();

    expect(accountsQueryOf(forward.request)).toEqual({ page: '2' });
    expect(app.main().getByRole('table', { name: 'Comptes inscrits, page 2 sur 2' })).toBeTruthy();
    expect(document.activeElement).toBe(app.accountsHeading());
    expect(isInactive(next())).toBe(true);
    await userEvent.click(next());
    expect(app.noReadInFlight()).toEqual([]);

    await userEvent.click(previous());
    const back = await app.pendingRead();
    servePage(FIRST_PAGE)(back);
    await app.settle();

    expect(accountsQueryOf(back.request)).toEqual({ page: '1' });
    expect(app.main().getByRole('table', { name: 'Comptes inscrits, page 1 sur 2' })).toBeTruthy();
    expect(document.activeElement).toBe(app.accountsHeading());
  });

  it('affiche l’état banni avec motif et échéance, le badge Vous et aucune action sur son propre compte ni sur un admin', async () => {
    const { table, rowHeaderOf, dataCellsOf, cellOf } = await openAdmin();

    expect(within(rowHeaderOf(ANA)).getByText('Vous')).toBeTruthy();
    expect(
      [BOB, CHLOE, DENIS, EMMA].map((account) => within(rowHeaderOf(account)).queryByText('Vous')),
    ).toEqual([null, null, null, null]);
    expect(dataCellsOf(ANA).map(normalized)).toEqual([
      '5 janvier 2026',
      'Administrateur',
      'Actif',
      'Activée',
      '1 session active',
    ]);
    expect(normalized(cellOf(DENIS, 1))).toBe('Administrateur');
    const chloeState = cellOf(CHLOE, 2);
    expect(within(chloeState).getByText('Banni')).toBeTruthy();
    expect(
      within(chloeState).getByText('Motif : Spam répété · jusqu’au 18 novembre 2026'),
    ).toBeTruthy();
    const emmaState = cellOf(EMMA, 2);
    expect(within(emmaState).getByText('Banni')).toBeTruthy();
    expect(within(emmaState).getByText('Motif : Insultes · sans limite')).toBeTruthy();
    expect(within(table()).queryAllByRole('button')).toEqual([]);
  });

  it('affiche une erreur de chargement et recharge sur Réessayer', async () => {
    const app = await openAccountApp('/admin', ADMIN_SESSION, [
      {
        request: isAccountsRead,
        reply: refuse(500, { type: 'about:blank', title: 'Erreur interne', status: 500 }),
      },
    ]);
    const failure = 'La liste des comptes n’a pas pu être chargée.';

    expect(app.main().getByText(failure)).toBeTruthy();
    expect(app.main().queryByRole('table')).toBeNull();
    expect(toastStackOf(app.root).queryByRole('list', { name: 'Notifications' })).toBeNull();

    await userEvent.click(app.main().getByRole('button', { name: 'Réessayer' }));
    const retry = await app.pending(isAccountsRead);
    servePage(FIRST_PAGE)(retry);
    await app.settle();

    expect(accountsQueryOf(retry.request)).toEqual({ page: '1' });
    expect(app.main().queryByText(failure)).toBeNull();
    expect(within(app.main().getByRole('table')).getAllByRole('rowheader')).toHaveLength(20);
  });

  it('quitte l’espace vers l’accueil quand la session perd le rôle admin', async () => {
    const app = await openAdmin();

    const refreshed = TestBed.inject(SessionStore).refresh();
    await app.answer({
      request: GET_SESSION,
      reply: (req) => {
        req.flush(aSessionBody({ id: 'user-ana', name: 'Ana Lefèvre', role: 'user' }));
      },
    });
    await refreshed;
    await app.settle();

    expect(app.router.url).toBe('/');
    expect(app.main().queryByRole('heading', { level: 1, name: 'Administration' })).toBeNull();
  });

  it('n’a aucune violation axe', async () => {
    const { root, router } = await openAdmin();

    const results = await axe.run(root, AXE_OPTIONS);

    expect(router.url).toBe('/admin');
    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});
