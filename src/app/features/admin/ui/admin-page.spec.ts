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
import { asDialog, openedAsModal } from '../../../../testing/dialog-polyfill';
import {
  aBannedStatus,
  accountsPage,
  accountsQueryOf,
  anAccountPage,
  anAdminAccount,
  isAccountsRead,
  isBan,
  isDeleteAccount,
  isRemoveTwoFactor,
  isRevokeSessions,
  isUnban,
  noContent,
  servePage,
} from '../testing/admin-http';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;

const ADMIN_SESSION = aSessionBody({
  id: 'user-ana',
  name: 'Ana Lefèvre',
  role: 'admin',
  twoFactorEnabled: true,
});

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

const withAccount = (page: AdminAccountPage, account: AdminAccount): AdminAccountPage => ({
  ...page,
  items: page.items.map((item) => (item.id === account.id ? account : item)),
});

const withoutAccount = (page: AdminAccountPage, account: AdminAccount): AdminAccountPage => ({
  ...page,
  items: page.items.filter((item) => item.id !== account.id),
  total: page.total - 1,
});

const DURATION_LABELS = ['1 jour', '7 jours', '30 jours', 'Sans limite'] as const;
const REASON_REQUIRED = 'Indiquez le motif du bannissement.';
const REASON_TOO_LONG = 'Le motif ne doit pas dépasser 200 caractères.';

const normalized = (element: Element): string => element.textContent.replace(/\s+/g, ' ').trim();

const ACCOUNTS_TABLE = /^Comptes inscrits, page /;

type Scope = ReturnType<Awaited<ReturnType<typeof openAccountApp>>['main']>;

// La page porte aussi la section « Contenus masqués », avec son propre statut et sa pagination.
const accountsStatusIn = (main: Scope): HTMLElement => {
  const hiddenSection = main.queryByRole('region', { name: 'Contenus masqués' });
  const [status, ...others] = main
    .getAllByRole('status')
    .filter((candidate) => hiddenSection?.contains(candidate) !== true);
  if (status === undefined || others.length > 0)
    throw new Error('un seul statut des comptes attendu');
  return status;
};

const accountsPagesIn = (main: Scope): Scope =>
  within(main.getByRole('navigation', { name: 'Pages des comptes' }));

const isInactive = (button: HTMLElement): boolean =>
  button.hasAttribute('disabled') || button.getAttribute('aria-disabled') === 'true';

const openAdmin = async (page: AdminAccountPage = FIRST_PAGE) => {
  const app = await openAccountApp('/admin', ADMIN_SESSION, [accountsPage(page)]);
  const table = () => app.main().getByRole('table', { name: ACCOUNTS_TABLE });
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
  const actionsOf = (account: AdminAccount) => within(cellOf(account, 5));
  const rowOf = (account: AdminAccount): HTMLElement => {
    const row = rowHeaderOf(account).closest('tr');
    if (row === null) throw new Error(`ligne de ${account.name} hors d’un tr`);
    return row;
  };
  const dialogs = () => app.view.queryAllByRole('dialog');
  const toasts = (): string[] => {
    const list = toastStackOf(app.root).queryByRole('list', { name: 'Notifications' });
    return list === null ? [] : within(list).getAllByRole('listitem').map(normalized);
  };
  const askToBan = async (account: AdminAccount) => {
    const opener = actionsOf(account).getByRole('button', { name: 'Bannir' });
    await userEvent.click(opener);
    await app.settle();
    const dialog = asDialog(app.view.getByRole('dialog', { name: `Bannir ${account.name} ?` }));
    const inside = within(dialog);
    const reason = () => inside.getByRole('textbox', { name: 'Motif' });
    const submit = () => inside.getByRole('button', { name: 'Bannir le compte' });
    return { opener, dialog, inside, reason, submit };
  };
  const banRequestsOf = (account: AdminAccount) => {
    TestBed.tick();
    return app.httpMock.match(isBan(account.id));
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
    actionsOf,
    rowOf,
    dialogs,
    toasts,
    askToBan,
    banRequestsOf,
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
      'Actions',
    ]);
    expect(within(table()).getAllByRole('rowheader')).toHaveLength(20);
    expect(within(rowHeaderOf(BOB)).getByText('bob@example.com')).toBeTruthy();
    expect(dataCellsOf(BOB).map(normalized)).toEqual([
      '12 mars 2026',
      'Membre',
      'Actif',
      'Désactivée',
      '2 sessions actives',
      'Bannir Révoquer les sessions Supprimer',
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

    expect(normalized(accountsStatusIn(main()))).toBe('23 comptes');
  });

  it('cherche par nom ou email à la soumission, et repart de la première page', async () => {
    const app = await openAdmin();
    await userEvent.click(
      accountsPagesIn(app.main()).getByRole('button', { name: 'Page suivante' }),
    );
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
    expect(normalized(accountsStatusIn(app.main()))).toBe('2 comptes');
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
    expect(normalized(accountsStatusIn(app.main()))).toBe('Aucun compte ne correspond à « zoé ».');
  });

  it('passe à la page suivante puis précédente, boutons inactifs aux bornes, focus sur Comptes', async () => {
    const app = await openAdmin();
    const previous = () =>
      accountsPagesIn(app.main()).getByRole('button', { name: 'Page précédente' });
    const next = () => accountsPagesIn(app.main()).getByRole('button', { name: 'Page suivante' });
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
    const { rowHeaderOf, dataCellsOf, cellOf } = await openAdmin();

    expect(within(rowHeaderOf(ANA)).getByText('Vous')).toBeTruthy();
    expect(
      [BOB, CHLOE, DENIS, EMMA].map((account) => within(rowHeaderOf(account)).queryByText('Vous')),
    ).toEqual([null, null, null, null]);
    expect(dataCellsOf(ANA).slice(0, 5).map(normalized)).toEqual([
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
    expect(
      [ANA, DENIS].map((account) => within(cellOf(account, 5)).queryAllByRole('button')),
    ).toEqual([[], []]);
    expect(
      [ANA, DENIS].map(
        (account) => within(cellOf(account, 5)).queryByText('Aucune action possible') !== null,
      ),
    ).toEqual([true, true]);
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
    expect(app.main().queryByRole('table', { name: ACCOUNTS_TABLE })).toBeNull();
    expect(toastStackOf(app.root).queryByRole('list', { name: 'Notifications' })).toBeNull();

    await userEvent.click(app.main().getByRole('button', { name: 'Réessayer' }));
    const retry = await app.pending(isAccountsRead);
    servePage(FIRST_PAGE)(retry);
    await app.settle();

    expect(accountsQueryOf(retry.request)).toEqual({ page: '1' });
    expect(app.main().queryByText(failure)).toBeNull();
    expect(
      within(app.main().getByRole('table', { name: ACCOUNTS_TABLE })).getAllByRole('rowheader'),
    ).toHaveLength(20);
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

  describe('bannir et débannir', () => {
    const BANNED_BOB = anAdminAccount({ ...BOB, status: aBannedStatus('Spam répété', null) });
    const ACTIVE_CHLOE = anAdminAccount({ ...CHLOE, status: { kind: 'active' } });

    it('propose Bannir aux membres actifs et Débannir aux bannis, chaque bouton décrit par sa ligne', async () => {
      const { table, actionsOf } = await openAdmin();

      expect(
        [BOB, CHLOE, EMMA].map((account) =>
          actionsOf(account).getAllByRole('button').map(normalized),
        ),
      ).toEqual([
        ['Bannir', 'Révoquer les sessions', 'Supprimer'],
        ['Débannir', 'Supprimer'],
        ['Débannir', 'Supprimer'],
      ]);
      expect(
        within(table()).getByRole('button', { name: 'Bannir', description: /Bob Martin/ }),
      ).toBe(actionsOf(BOB).getByRole('button', { name: 'Bannir' }));
      expect(
        within(table()).getByRole('button', { name: 'Débannir', description: /Chloé Durand/ }),
      ).toBe(actionsOf(CHLOE).getByRole('button', { name: 'Débannir' }));
    });

    it('ouvre la modale Bannir Bob Martin ? depuis la ligne, hors du tableau, focus sur le motif', async () => {
      const app = await openAdmin();

      const { dialog, inside, reason } = await app.askToBan(BOB);

      expect(openedAsModal(dialog)).toBe(true);
      expect(app.table().contains(dialog)).toBe(false);
      expect(document.activeElement).toBe(reason());
      expect(
        inside.getByText(
          'Ses sessions seront révoquées et la connexion lui sera refusée. Ses recettes et commentaires restent visibles.',
        ),
      ).toBeTruthy();
      const durations = within(inside.getByRole('group', { name: 'Durée' }));
      expect(
        durations
          .getAllByRole('radio')
          .map((radio) => [
            DURATION_LABELS.find((name) => durations.queryByRole('radio', { name }) === radio),
            radio instanceof HTMLInputElement && radio.checked,
          ]),
      ).toEqual([
        ['1 jour', false],
        ['7 jours', true],
        ['30 jours', false],
        ['Sans limite', false],
      ]);
      expect(inside.getAllByRole('button').map(normalized)).toEqual([
        'Bannir le compte',
        'Annuler',
      ]);
    });

    it('compte les caractères du motif, annoncés avec le champ', async () => {
      const app = await openAdmin();
      const { inside, reason } = await app.askToBan(BOB);
      expect(inside.getByRole('textbox', { name: 'Motif', description: /0\/200/ })).toBe(reason());

      await userEvent.type(reason(), 'Spam répété');

      expect(inside.getByRole('textbox', { name: 'Motif', description: /11\/200/ })).toBe(reason());
    });

    it('exige un motif : erreur sous le champ, champ invalide, aucune requête', async () => {
      const app = await openAdmin();
      const { dialog, inside, reason, submit } = await app.askToBan(BOB);

      await userEvent.click(submit());
      await app.settle();

      expect(inside.getByText(REASON_REQUIRED)).toBeTruthy();
      expect(reason().getAttribute('aria-invalid')).toBe('true');
      expect(
        inside.getByRole('textbox', { name: 'Motif', description: new RegExp(REASON_REQUIRED) }),
      ).toBe(reason());
      expect(app.banRequestsOf(BOB)).toEqual([]);
      expect(app.dialogs()).toEqual([dialog]);
    });

    it.each([
      ['fait d’espaces', '   ', REASON_REQUIRED],
      ['de 201 caractères', 'a'.repeat(201), REASON_TOO_LONG],
    ])('refuse un motif %s sans envoyer de requête', async (_case, typed, message) => {
      const app = await openAdmin();
      const { dialog, inside, reason, submit } = await app.askToBan(BOB);

      await userEvent.click(reason());
      await userEvent.paste(typed);
      await userEvent.click(submit());
      await app.settle();

      expect(inside.getByText(message)).toBeTruthy();
      expect(reason().getAttribute('aria-invalid')).toBe('true');
      expect(app.banRequestsOf(BOB)).toEqual([]);
      expect(app.dialogs()).toEqual([dialog]);
    });

    it('accepte un motif de 200 caractères', async () => {
      const app = await openAdmin();
      const { reason, submit } = await app.askToBan(BOB);

      await userEvent.click(reason());
      await userEvent.paste('a'.repeat(200));
      await userEvent.click(submit());
      const ban = await app.pending(isBan(BOB.id));

      expect(ban.request.body).toEqual({ reason: 'a'.repeat(200), durationDays: 7 });
    });

    it.each([
      ['1 jour', 1],
      ['7 jours', 7],
      ['30 jours', 30],
      ['Sans limite', null],
    ])('bannit pour la durée « %s », la modale fermée avant l’envoi', async (label, days) => {
      const app = await openAdmin();
      const { inside, reason, submit } = await app.askToBan(BOB);

      await userEvent.type(reason(), 'Spam répété');
      await userEvent.click(inside.getByRole('radio', { name: label }));
      await userEvent.click(submit());
      const ban = await app.pending(isBan(BOB.id));

      expect(app.dialogs()).toEqual([]);
      expect(ban.request.body).toEqual({ reason: 'Spam répété', durationDays: days });
    });

    it('annonce le bannissement, rafraîchit la liste et garde le focus sur le bouton devenu Débannir', async () => {
      const app = await openAdmin();
      const { opener, reason, submit } = await app.askToBan(BOB);
      await userEvent.type(reason(), 'Spam répété');
      await userEvent.click(submit());

      noContent(await app.pending(isBan(BOB.id)));
      const reread = await app.pendingRead();
      servePage(withAccount(FIRST_PAGE, BANNED_BOB))(reread);
      await app.settle();

      expect(accountsQueryOf(reread.request)).toEqual({ page: '1' });
      expect(app.toasts()).toEqual(['Succès : Compte de Bob Martin banni.']);
      expect(within(app.cellOf(BOB, 2)).getByText('Banni')).toBeTruthy();
      expect(app.actionsOf(BOB).getByRole('button', { name: 'Débannir' })).toBe(opener);
      expect(document.activeElement).toBe(opener);
    });

    it.each([
      [
        'Annuler',
        async (dialog: HTMLDialogElement) => {
          await userEvent.click(within(dialog).getByRole('button', { name: 'Annuler' }));
        },
      ],
      [
        'Échap',
        async () => {
          await userEvent.keyboard('{Escape}');
        },
      ],
    ])('annule sans requête par %s, focus rendu au bouton Bannir', async (_way, dismiss) => {
      const app = await openAdmin();
      const { opener, dialog, reason } = await app.askToBan(BOB);
      await userEvent.type(reason(), 'Spam répété');

      await dismiss(dialog);
      await app.settle();

      expect(app.dialogs()).toEqual([]);
      expect(app.banRequestsOf(BOB)).toEqual([]);
      expect(app.toasts()).toEqual([]);
      expect(document.activeElement).toBe(opener);
    });

    it('débannit sans confirmation, annonce, rafraîchit et garde le focus sur le bouton devenu Bannir', async () => {
      const app = await openAdmin();
      const opener = app.actionsOf(CHLOE).getByRole('button', { name: 'Débannir' });

      await userEvent.click(opener);
      const unban = await app.pending(isUnban(CHLOE.id));
      expect(app.dialogs()).toEqual([]);
      expect(app.view.queryAllByRole('alertdialog')).toEqual([]);
      noContent(unban);
      servePage(withAccount(FIRST_PAGE, ACTIVE_CHLOE))(await app.pendingRead());
      await app.settle();

      expect(app.toasts()).toEqual(['Succès : Compte de Chloé Durand débanni.']);
      expect(normalized(within(app.cellOf(CHLOE, 2)).getByText('Actif'))).toBe('Actif');
      expect(app.actionsOf(CHLOE).getByRole('button', { name: 'Bannir' })).toBe(opener);
      expect(document.activeElement).toBe(opener);
    });

    it('ignore un second clic pendant l’envoi, ligne marquée occupée', async () => {
      const app = await openAdmin();
      const opener = app.actionsOf(CHLOE).getByRole('button', { name: 'Débannir' });

      await userEvent.click(opener);
      const unban = await app.pending(isUnban(CHLOE.id));
      await userEvent.click(opener);
      TestBed.tick();

      expect(app.httpMock.match(isUnban(CHLOE.id))).toEqual([]);
      expect(app.rowOf(CHLOE).getAttribute('aria-busy')).toBe('true');
      expect(opener.hasAttribute('disabled')).toBe(false);

      noContent(unban);
      servePage(withAccount(FIRST_PAGE, ACTIVE_CHLOE))(await app.pendingRead());
      await app.settle();

      expect(app.rowOf(CHLOE).hasAttribute('aria-busy')).toBe(false);
    });

    it('signale un compte disparu et rafraîchit la liste', async () => {
      const app = await openAdmin();
      const { reason, submit } = await app.askToBan(BOB);
      await userEvent.type(reason(), 'Spam répété');
      await userEvent.click(submit());

      refuse(404, { type: 'about:blank', title: 'Ressource introuvable', status: 404 })(
        await app.pending(isBan(BOB.id)),
      );
      servePage(withoutAccount(FIRST_PAGE, BOB))(await app.pendingRead());
      await app.settle();

      expect(app.toasts()).toEqual(['Avertissement : Ce compte n’existe plus.']);
      expect(
        within(app.table())
          .getAllByRole('rowheader')
          .filter((header) => within(header).queryByText(BOB.name) !== null),
      ).toEqual([]);
    });

    it.each(['ADMIN_TARGET', 'SELF_TARGET'])(
      'signale une action impossible sur ce compte au refus %s, sans relire la liste',
      async (code) => {
        const app = await openAdmin();

        await userEvent.click(app.actionsOf(CHLOE).getByRole('button', { name: 'Débannir' }));
        refuse(403, { type: 'about:blank', title: 'Action impossible', status: 403, code })(
          await app.pending(isUnban(CHLOE.id)),
        );
        await app.settle();

        expect(app.toasts()).toEqual(['Erreur : Cette action est impossible sur ce compte.']);
        expect(app.noReadInFlight()).toEqual([]);
      },
    );

    it('relit la session et quitte l’espace quand une action est refusée faute du rôle admin', async () => {
      const app = await openAdmin();

      await userEvent.click(app.actionsOf(CHLOE).getByRole('button', { name: 'Débannir' }));
      refuse(403, {
        type: 'about:blank',
        title: 'Action réservée à l’administration',
        status: 403,
      })(await app.pending(isUnban(CHLOE.id)));
      await app.answer({
        request: GET_SESSION,
        reply: (req) => {
          req.flush(aSessionBody({ id: 'user-ana', name: 'Ana Lefèvre', role: 'user' }));
        },
      });
      await app.settle();

      expect(app.router.url).toBe('/');
    });

    it('n’a aucune violation axe, modale de bannissement ouverte', async () => {
      const app = await openAdmin();
      const { dialog } = await app.askToBan(BOB);

      const results = await axe.run(app.root, AXE_OPTIONS);

      expect(openedAsModal(dialog)).toBe(true);
      expect(
        results.violations.map(
          (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
        ),
      ).toEqual([]);
    });
  });

  describe('révoquer les sessions et retirer la double authentification', () => {
    const IRIS = anAdminAccount({
      id: 'account-iris',
      name: 'Iris Caron',
      email: 'iris@example.com',
      twoFactorEnabled: true,
      activeSessions: 1,
    });
    const JULES = anAdminAccount({
      id: 'account-jules',
      name: 'Jules Faure',
      email: 'jules@example.com',
      twoFactorEnabled: true,
      activeSessions: 0,
    });
    const PAGE = anAccountPage([ANA, BOB, CHLOE, DENIS, IRIS, JULES]);

    const REVOKE = {
      button: 'Révoquer les sessions',
      title: (name: string) => `Révoquer les sessions de ${name} ?`,
      message: 'Toutes ses sessions seront fermées ; il sera déconnecté à sa prochaine action.',
      confirm: 'Révoquer',
      request: isRevokeSessions,
    };
    const REMOVE_TWO_FACTOR = {
      button: 'Retirer la 2FA',
      title: (name: string) => `Retirer la double authentification de ${name} ?`,
      message:
        'Son secret et ses codes de secours seront effacés et ses sessions fermées. Il se reconnectera avec son mot de passe et pourra la réactiver.',
      confirm: 'Retirer',
      request: isRemoveTwoFactor,
    };
    type Action = typeof REVOKE;

    const openWithActions = async () => {
      const app = await openAdmin(PAGE);
      const confirmations = () => app.view.queryAllByRole('alertdialog');
      const askTo = async (action: Action, account: AdminAccount) => {
        const opener = app.actionsOf(account).getByRole('button', { name: action.button });
        await userEvent.click(opener);
        await app.settle();
        const dialog = asDialog(
          app.view.getByRole('alertdialog', {
            name: action.title(account.name),
            description: action.message,
          }),
        );
        const inside = within(dialog);
        const confirm = () => inside.getByRole('button', { name: action.confirm });
        return { opener, dialog, inside, confirm };
      };
      const requestsOf = (action: Action, account: AdminAccount) => {
        TestBed.tick();
        return app.httpMock.match(action.request(account.id));
      };
      return { ...app, confirmations, askTo, requestsOf };
    };

    it('propose Révoquer les sessions aux comptes qui en ont et Retirer la 2FA à ceux qui l’ont activée', async () => {
      const { actionsOf, table } = await openWithActions();

      expect(
        [BOB, CHLOE, IRIS, JULES].map((account) =>
          actionsOf(account).getAllByRole('button').map(normalized),
        ),
      ).toEqual([
        ['Bannir', 'Révoquer les sessions', 'Supprimer'],
        ['Débannir', 'Supprimer'],
        ['Bannir', 'Révoquer les sessions', 'Retirer la 2FA', 'Supprimer'],
        ['Bannir', 'Retirer la 2FA', 'Supprimer'],
      ]);
      expect(
        within(table()).getByRole('button', {
          name: 'Révoquer les sessions',
          description: /Iris Caron/,
        }),
      ).toBe(actionsOf(IRIS).getByRole('button', { name: 'Révoquer les sessions' }));
      expect(
        within(table()).getByRole('button', { name: 'Retirer la 2FA', description: /Jules Faure/ }),
      ).toBe(actionsOf(JULES).getByRole('button', { name: 'Retirer la 2FA' }));
      expect(actionsOf(ANA).queryAllByRole('button')).toEqual([]);
    });

    it('demande confirmation avant de révoquer, sans requête tant qu’elle est ouverte', async () => {
      const app = await openWithActions();

      const { dialog, inside } = await app.askTo(REVOKE, BOB);

      expect(openedAsModal(dialog)).toBe(true);
      expect(inside.getAllByRole('button').map(normalized)).toEqual(['Annuler', 'Révoquer']);
      expect(app.requestsOf(REVOKE, BOB)).toEqual([]);
    });

    it('révoque après confirmation, annonce, rafraîchit la liste et met le focus sur la ligne', async () => {
      const app = await openWithActions();
      const { confirm } = await app.askTo(REVOKE, BOB);

      await userEvent.click(confirm());
      const revoke = await app.pending(isRevokeSessions(BOB.id));
      expect(revoke.request.body).toBeNull();
      noContent(revoke);
      const reread = await app.pendingRead();
      servePage(withAccount(PAGE, anAdminAccount({ ...BOB, activeSessions: 0 })))(reread);
      await app.settle();

      expect(accountsQueryOf(reread.request)).toEqual({ page: '1' });
      expect(app.confirmations()).toEqual([]);
      expect(app.toasts()).toEqual(['Succès : Sessions de Bob Martin révoquées.']);
      expect(normalized(app.cellOf(BOB, 4))).toBe('Aucune session');
      expect(app.actionsOf(BOB).getAllByRole('button').map(normalized)).toEqual([
        'Bannir',
        'Supprimer',
      ]);
      expect(document.activeElement).toBe(app.rowHeaderOf(BOB));
    });

    it('retire la 2FA après confirmation, annonce, rafraîchit la liste et met le focus sur la ligne', async () => {
      const app = await openWithActions();
      const { confirm } = await app.askTo(REMOVE_TWO_FACTOR, IRIS);

      await userEvent.click(confirm());
      const removal = await app.pending(isRemoveTwoFactor(IRIS.id));
      expect(removal.request.body).toBeNull();
      noContent(removal);
      servePage(
        withAccount(PAGE, anAdminAccount({ ...IRIS, twoFactorEnabled: false, activeSessions: 0 })),
      )(await app.pendingRead());
      await app.settle();

      expect(app.confirmations()).toEqual([]);
      expect(app.toasts()).toEqual(['Succès : Double authentification de Iris Caron retirée.']);
      expect(normalized(app.cellOf(IRIS, 3))).toBe('Désactivée');
      expect(app.actionsOf(IRIS).getAllByRole('button').map(normalized)).toEqual([
        'Bannir',
        'Supprimer',
      ]);
      expect(document.activeElement).toBe(app.rowHeaderOf(IRIS));
    });

    it.each([
      ['révocation', 'Annuler', REVOKE, BOB],
      ['révocation', 'Échap', REVOKE, BOB],
      ['retrait de la 2FA', 'Annuler', REMOVE_TWO_FACTOR, IRIS],
      ['retrait de la 2FA', 'Échap', REMOVE_TWO_FACTOR, IRIS],
    ])(
      'n’envoie rien quand la confirmation de %s est annulée par %s, focus rendu au bouton',
      async (_action, way, action, account) => {
        const app = await openWithActions();
        const { opener, inside } = await app.askTo(action, account);

        if (way === 'Échap') await userEvent.keyboard('{Escape}');
        else await userEvent.click(inside.getByRole('button', { name: 'Annuler' }));
        await app.settle();

        expect(app.confirmations()).toEqual([]);
        expect(app.requestsOf(action, account)).toEqual([]);
        expect(app.toasts()).toEqual([]);
        expect(document.activeElement).toBe(opener);
      },
    );

    it('ignore un second clic pendant l’envoi, sans nouvelle confirmation', async () => {
      const app = await openWithActions();
      const { opener, confirm } = await app.askTo(REVOKE, BOB);
      await userEvent.click(confirm());
      const revoke = await app.pending(isRevokeSessions(BOB.id));

      await userEvent.click(opener);
      await app.settle();

      expect(app.confirmations()).toEqual([]);
      expect(app.requestsOf(REVOKE, BOB)).toEqual([]);
      expect(app.rowOf(BOB).getAttribute('aria-busy')).toBe('true');

      noContent(revoke);
      servePage(withAccount(PAGE, anAdminAccount({ ...BOB, activeSessions: 0 })))(
        await app.pendingRead(),
      );
      await app.settle();

      expect(app.rowOf(BOB).hasAttribute('aria-busy')).toBe(false);
    });

    it('signale une 2FA déjà retirée et rafraîchit la liste', async () => {
      const app = await openWithActions();
      const { confirm } = await app.askTo(REMOVE_TWO_FACTOR, IRIS);
      await userEvent.click(confirm());

      refuse(409, {
        type: 'about:blank',
        title: 'Double authentification inactive',
        status: 409,
        code: 'TWO_FACTOR_NOT_ENABLED',
      })(await app.pending(isRemoveTwoFactor(IRIS.id)));
      servePage(withAccount(PAGE, anAdminAccount({ ...IRIS, twoFactorEnabled: false })))(
        await app.pendingRead(),
      );
      await app.settle();

      expect(app.toasts()).toEqual([
        'Information : La double authentification n’est déjà plus active.',
      ]);
      expect(normalized(app.cellOf(IRIS, 3))).toBe('Désactivée');
      expect(app.actionsOf(IRIS).queryByRole('button', { name: 'Retirer la 2FA' })).toBeNull();
    });

    it('signale un compte disparu au retrait de la 2FA et rafraîchit la liste', async () => {
      const app = await openWithActions();
      const { confirm } = await app.askTo(REMOVE_TWO_FACTOR, JULES);
      await userEvent.click(confirm());

      refuse(404, { type: 'about:blank', title: 'Ressource introuvable', status: 404 })(
        await app.pending(isRemoveTwoFactor(JULES.id)),
      );
      servePage(withoutAccount(PAGE, JULES))(await app.pendingRead());
      await app.settle();

      expect(app.toasts()).toEqual(['Avertissement : Ce compte n’existe plus.']);
      expect(
        within(app.table())
          .getAllByRole('rowheader')
          .filter((header) => within(header).queryByText(JULES.name) !== null),
      ).toEqual([]);
    });

    it('annonce l’échec avec le délai sur 429, sans relire la liste', async () => {
      const app = await openWithActions();
      const { confirm } = await app.askTo(REVOKE, BOB);
      await userEvent.click(confirm());

      (await app.pending(isRevokeSessions(BOB.id))).flush(null, {
        status: 429,
        statusText: 'Too Many Requests',
        headers: { 'Retry-After': '30' },
      });
      await app.settle();

      expect(app.toasts()).toEqual([
        'Avertissement : Trop de requêtes. Réessayez dans 30 secondes.',
      ]);
      expect(app.noReadInFlight()).toEqual([]);
      expect(normalized(app.cellOf(BOB, 4))).toBe('2 sessions actives');
    });

    it('n’a aucune violation axe, confirmation ouverte', async () => {
      const app = await openWithActions();
      const { dialog } = await app.askTo(REMOVE_TWO_FACTOR, IRIS);

      const results = await axe.run(app.root, AXE_OPTIONS);

      expect(openedAsModal(dialog)).toBe(true);
      expect(
        results.violations.map(
          (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
        ),
      ).toEqual([]);
    });
  });

  describe('supprimer un compte', () => {
    const PAGE = anAccountPage([ANA, BOB, CHLOE, DENIS, EMMA]);
    const DELETE_TITLE = 'Supprimer le compte de Bob Martin ?';
    const DELETE_MESSAGE =
      'Ses recettes, photos, favoris, commentaires et votes seront supprimés. Ses groupes passent à leur membre le plus ancien. Cette action est définitive.';

    const openForDeletion = async () => {
      const app = await openAdmin(PAGE);
      const confirmations = () => app.view.queryAllByRole('alertdialog');
      const deleteButtonOf = (account: AdminAccount) =>
        app.actionsOf(account).getByRole('button', { name: 'Supprimer' });
      const askToDelete = async (account: AdminAccount) => {
        const opener = deleteButtonOf(account);
        await userEvent.click(opener);
        await app.settle();
        const dialog = asDialog(
          app.view.getByRole('alertdialog', {
            name: `Supprimer le compte de ${account.name} ?`,
            description: DELETE_MESSAGE,
          }),
        );
        const inside = within(dialog);
        const confirm = () => inside.getByRole('button', { name: 'Supprimer' });
        return { opener, dialog, inside, confirm };
      };
      const deletionsOf = (account: AdminAccount) => {
        TestBed.tick();
        return app.httpMock.match(isDeleteAccount(account.id));
      };
      const rowNames = () =>
        within(app.table())
          .getAllByRole('rowheader')
          .map(
            (header) =>
              [ANA, BOB, CHLOE, DENIS, EMMA].find((a) => within(header).queryByText(a.name))?.name,
          );
      return { ...app, confirmations, deleteButtonOf, askToDelete, deletionsOf, rowNames };
    };

    it('propose Supprimer à chaque compte gérable, décrit par sa ligne, jamais à soi-même ni à un admin', async () => {
      const { table, actionsOf, deleteButtonOf } = await openForDeletion();

      expect(
        within(table()).getByRole('button', { name: 'Supprimer', description: /Emma Petit/ }),
      ).toBe(deleteButtonOf(EMMA));
      expect(
        [ANA, DENIS].map((account) =>
          actionsOf(account).queryByRole('button', { name: 'Supprimer' }),
        ),
      ).toEqual([null, null]);
    });

    it('demande confirmation avant de supprimer, sans requête tant qu’elle est ouverte', async () => {
      const app = await openForDeletion();

      const { dialog, inside } = await app.askToDelete(BOB);

      expect(openedAsModal(dialog)).toBe(true);
      expect(normalized(inside.getByRole('heading'))).toBe(DELETE_TITLE);
      expect(inside.getAllByRole('button').map(normalized)).toEqual(['Annuler', 'Supprimer']);
      expect(app.deletionsOf(BOB)).toEqual([]);
    });

    it('supprime après confirmation, retire la ligne, annonce et met le focus sur Comptes', async () => {
      const app = await openForDeletion();
      const { confirm } = await app.askToDelete(BOB);

      await userEvent.click(confirm());
      const deletion = await app.pending(isDeleteAccount(BOB.id));
      expect(deletion.request.body).toBeNull();
      noContent(deletion);
      const reread = await app.pendingRead();
      servePage(withoutAccount(PAGE, BOB))(reread);
      await app.settle();

      expect(accountsQueryOf(reread.request)).toEqual({ page: '1' });
      expect(app.confirmations()).toEqual([]);
      expect(app.toasts()).toEqual(['Succès : Compte de Bob Martin supprimé.']);
      expect(app.rowNames()).toEqual([ANA.name, CHLOE.name, DENIS.name, EMMA.name]);
      expect(normalized(accountsStatusIn(app.main()))).toBe('4 comptes');
      expect(document.activeElement).toBe(app.accountsHeading());
    });

    it.each(['Annuler', 'Échap'])(
      'n’envoie rien quand la confirmation est annulée par %s, focus rendu au bouton Supprimer',
      async (way) => {
        const app = await openForDeletion();
        const { opener, inside } = await app.askToDelete(BOB);

        if (way === 'Échap') await userEvent.keyboard('{Escape}');
        else await userEvent.click(inside.getByRole('button', { name: 'Annuler' }));
        await app.settle();

        expect(app.confirmations()).toEqual([]);
        expect(app.deletionsOf(BOB)).toEqual([]);
        expect(app.toasts()).toEqual([]);
        expect(app.rowNames()).toEqual([ANA.name, BOB.name, CHLOE.name, DENIS.name, EMMA.name]);
        expect(document.activeElement).toBe(opener);
      },
    );

    it('signale un compte déjà supprimé et rafraîchit la liste', async () => {
      const app = await openForDeletion();
      const { confirm } = await app.askToDelete(BOB);
      await userEvent.click(confirm());

      refuse(404, { type: 'about:blank', title: 'Ressource introuvable', status: 404 })(
        await app.pending(isDeleteAccount(BOB.id)),
      );
      servePage(withoutAccount(PAGE, BOB))(await app.pendingRead());
      await app.settle();

      expect(app.toasts()).toEqual(['Avertissement : Ce compte n’existe plus.']);
      expect(app.rowNames()).toEqual([ANA.name, CHLOE.name, DENIS.name, EMMA.name]);
    });

    it('signale une suppression impossible sur un compte devenu admin, sans relire la liste', async () => {
      const app = await openForDeletion();
      const { confirm } = await app.askToDelete(BOB);
      await userEvent.click(confirm());

      refuse(403, {
        type: 'about:blank',
        title: 'Action impossible sur un compte administrateur',
        status: 403,
        code: 'ADMIN_TARGET',
      })(await app.pending(isDeleteAccount(BOB.id)));
      await app.settle();

      expect(app.toasts()).toEqual(['Erreur : Cette action est impossible sur ce compte.']);
      expect(app.noReadInFlight()).toEqual([]);
      expect(app.rowNames()).toEqual([ANA.name, BOB.name, CHLOE.name, DENIS.name, EMMA.name]);
    });

    it('parcourt toutes les actions d’une ligne au clavier et supprime sans souris', async () => {
      const app = await openForDeletion();
      const first = app.actionsOf(BOB).getByRole('button', { name: 'Bannir' });
      first.focus();
      const tabToNext = async (): Promise<string> => {
        await userEvent.tab();
        return document.activeElement === null ? '' : normalized(document.activeElement);
      };
      const reached = [await tabToNext(), await tabToNext(), await tabToNext()];

      expect(reached).toEqual(['Révoquer les sessions', 'Supprimer', 'Débannir']);
      expect(document.activeElement).toBe(
        app.actionsOf(CHLOE).getByRole('button', { name: 'Débannir' }),
      );

      await userEvent.tab({ shift: true });
      expect(document.activeElement).toBe(app.deleteButtonOf(BOB));
      await userEvent.keyboard('{Enter}');
      await app.settle();
      const dialog = app.view.getByRole('alertdialog', { name: DELETE_TITLE });
      expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Annuler' }));
      await userEvent.tab();
      expect(document.activeElement).toBe(
        within(dialog).getByRole('button', { name: 'Supprimer' }),
      );
      await userEvent.keyboard('{Enter}');
      noContent(await app.pending(isDeleteAccount(BOB.id)));
      servePage(withoutAccount(PAGE, BOB))(await app.pendingRead());
      await app.settle();

      expect(app.toasts()).toEqual(['Succès : Compte de Bob Martin supprimé.']);
      expect(document.activeElement).toBe(app.accountsHeading());
    });

    it('n’a aucune violation axe, confirmation de suppression ouverte', async () => {
      const app = await openForDeletion();
      const { dialog } = await app.askToDelete(BOB);

      const results = await axe.run(app.root, AXE_OPTIONS);

      expect(openedAsModal(dialog)).toBe(true);
      expect(
        results.violations.map(
          (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
        ),
      ).toEqual([]);
    });
  });
});
