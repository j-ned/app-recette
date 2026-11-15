import { TestBed } from '@angular/core/testing';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { openedAsModal } from '../../../../testing/dialog-polyfill';
import type { NoticeKind } from '../../../core/notifications/notice';
import type { Reply } from '../../auth/testing/auth-page.harness';
import { isGroupsRead } from '../../groups/testing/groups-http';
import { aPrivateRecipe } from '../../recipes/testing/recipe.builder';
import { WRITE_FAILURES } from '../../recipes/testing/write-failures';
import {
  FAMILLE_GROUP,
  GROUP_FIELD,
  PUBLISH,
  RESERVE,
  RESERVE_SUBMIT,
  type VisibilityFiche,
  groupsReadFailed,
  groupsServed,
  openVisibilityFiche,
  quoted,
  reservedFrom,
} from '../testing/visibility-fiche';
import { groupUnavailable, recipeGone, recipeNotPrivate } from '../testing/visibility-http';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;

const CARNET = aPrivateRecipe({ id: 'r-1', title: 'Carnet de mamie', canEdit: true });

const GROUP_REQUIRED = 'Choisissez un groupe.';
const NO_GROUP_HELP = 'Rejoignez ou créez un groupe pour partager une recette en privé.';
const READ_FAILURE = 'Vos groupes n’ont pas pu être chargés.';
const PRIVATE_STATEMENT = 'Privée : vous seul la voyez';
const GROUP_STATEMENT = `Visible des membres de ${quoted('Famille Martin')}`;
const RESERVED = {
  kind: 'success',
  text: `Recette réservée à ${quoted('Famille Martin')}.`,
};

describe('ReserveDialog — ouverture', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('ouvre en modale le dialogue « Réserver à un groupe », focus sur le choix du groupe', async () => {
    const fiche = await openVisibilityFiche(CARNET);

    const { dialog, inside, field } = await fiche.openReservation();

    expect(openedAsModal(dialog)).toBe(true);
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(document.activeElement).toBe(field());
    expect(fiche.namesOf(inside.getAllByRole('button'))).toEqual([RESERVE_SUBMIT, 'Annuler']);
  });

  it('propose les groupes de l’autrice triés par nom, aucun n’étant choisi d’avance', async () => {
    const fiche = await openVisibilityFiche(CARNET);

    const { groupOptions, chosen, described } = await fiche.openReservation();

    expect(groupOptions()).toEqual(['Famille Martin', 'Les cousins']);
    expect(chosen()).toEqual(['']);
    expect(described()).toEqual([]);
  });

  it('ne lit les groupes qu’une fois le dialogue demandé', async () => {
    const fiche = await openVisibilityFiche(CARNET);
    await fiche.settle();
    const before = fiche.groupsReads();

    await userEvent.click(await fiche.action(RESERVE));
    const reads = fiche.groupsReads();
    for (const read of reads) read.flush([FAMILLE_GROUP]);
    await fiche.settle();

    expect([before.length, reads.length]).toEqual([0, 1]);
  });

  it('ne propose aucun groupe tant que la lecture est en cours', async () => {
    const fiche = await openVisibilityFiche(CARNET);
    const opener = await fiche.action(RESERVE);
    await userEvent.click(opener);
    const read = await fiche.nextRequest(isGroupsRead);

    const { groupOptions } = await fiche.reservationDialog(opener);
    const whileReading = groupOptions();
    read.flush([FAMILLE_GROUP]);
    await fiche.settle();

    expect(whileReading).toEqual([]);
    expect(groupOptions()).toEqual(['Famille Martin']);
  });

  it('invite à rejoindre ou créer un groupe quand l’autrice n’en a aucun, sans rien envoyer', async () => {
    const fiche = await openVisibilityFiche(CARNET);
    const { dialog, groupOptions, described, links, submit } = await fiche.openReservation(
      groupsServed([]),
    );
    const help = described();

    await userEvent.click(submit());
    await fiche.settle();

    expect(groupOptions()).toEqual([]);
    expect(help).toEqual([NO_GROUP_HELP]);
    expect(links().map((link) => link.getAttribute('href'))).toEqual(['/groupes']);
    expect(fiche.changes()).toEqual([]);
    expect(fiche.view.queryAllByRole('dialog', { name: RESERVE })).toEqual([dialog]);
  });

  it('dit dans le dialogue que les groupes n’ont pas pu être lus, sans toast ni envoi', async () => {
    const fiche = await openVisibilityFiche(CARNET);
    const { groupOptions, described, submit } = await fiche.openReservation(groupsReadFailed);
    const help = described();

    await userEvent.click(submit());
    await fiche.settle();

    expect(groupOptions()).toEqual([]);
    expect(help).toEqual([READ_FAILURE]);
    expect(fiche.notices()).toEqual([]);
    expect(fiche.changes()).toEqual([]);
  });
});

describe('ReserveDialog — validation', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('exige un groupe : erreur décrivant le champ, champ invalide et focalisé, aucune requête', async () => {
    const fiche = await openVisibilityFiche(CARNET);
    const { dialog, field, described, submit } = await fiche.openReservation();

    await userEvent.click(submit());
    await fiche.settle();

    expect(described()).toEqual([GROUP_REQUIRED]);
    expect(field().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(field());
    expect(fiche.changes()).toEqual([]);
    expect(fiche.view.queryAllByRole('dialog', { name: RESERVE })).toEqual([dialog]);
  });

  it('retire l’erreur une fois un groupe choisi', async () => {
    const fiche = await openVisibilityFiche(CARNET);
    const { field, described, submit, choose } = await fiche.openReservation();
    await userEvent.click(submit());
    await fiche.settle();

    await choose('Les cousins');
    await fiche.settle();

    expect(described()).toEqual([]);
    expect(field().getAttribute('aria-invalid')).not.toBe('true');
  });
});

describe('ReserveDialog — réserver', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('réserve la recette au groupe choisi : corps envoyé, dialogue fermé, badge et panneau à jour, catalogue, toast', async () => {
    const fiche = await openVisibilityFiche(CARNET);

    const { request } = await fiche.reserve('Famille Martin', fiche.served(reservedFrom(CARNET)));

    expect(request.request.body).toEqual({ kind: 'group', groupId: FAMILLE_GROUP.id });
    expect(fiche.view.queryAllByRole('dialog', { name: RESERVE })).toEqual([]);
    expect(fiche.badges()).toEqual(['Groupe Famille Martin']);
    expect(await fiche.actions()).toEqual([PUBLISH]);
    expect(await fiche.statement()).toBe(GROUP_STATEMENT);
    expect(fiche.shownInCatalogue('r-1')?.visibility).toEqual(reservedFrom(CARNET).visibility);
    expect(fiche.notices()).toEqual([RESERVED]);
  });

  it('porte le focus sur « Rendre publique », seule action restante', async () => {
    const fiche = await openVisibilityFiche(CARNET);

    await fiche.reserve('Famille Martin', fiche.served(reservedFrom(CARNET)));

    expect(document.activeElement).toBe(await fiche.action(PUBLISH));
  });

  it('n’envoie qu’une réservation pour un double clic', async () => {
    const fiche = await openVisibilityFiche(CARNET);
    const { choose, submit } = await fiche.openReservation();
    await choose('Famille Martin');

    await userEvent.dblClick(submit());
    fiche.served(reservedFrom(CARNET))(await fiche.change());
    await fiche.settle();

    expect(fiche.changes()).toEqual([]);
    expect(fiche.notices()).toEqual([RESERVED]);
  });

  it.each([
    {
      way: '« Annuler »',
      dismiss: async (dialog: HTMLDialogElement) => {
        await userEvent.click(within(dialog).getByRole('button', { name: 'Annuler' }));
      },
    },
    {
      way: 'Échap',
      dismiss: async () => {
        await userEvent.keyboard('{Escape}');
      },
    },
    {
      way: 'un clic sur le fond',
      dismiss: async (dialog: HTMLDialogElement) => {
        await userEvent.click(dialog);
      },
    },
  ])(
    'ferme sans rien envoyer par $way, fiche ouverte, focus rendu à « Réserver à un groupe »',
    async ({ dismiss }) => {
      const fiche = await openVisibilityFiche(CARNET);
      const { opener, dialog, choose } = await fiche.openReservation();
      await choose('Famille Martin');

      await dismiss(dialog);
      await fiche.settle();

      expect(fiche.view.queryAllByRole('dialog', { name: RESERVE })).toEqual([]);
      expect(fiche.ficheTitle()).not.toBeNull();
      expect(fiche.changes()).toEqual([]);
      expect(fiche.notices()).toEqual([]);
      expect(fiche.badges()).toEqual(['Privée']);
      expect(document.activeElement).toBe(opener);
    },
  );
});

interface ReservationFailure {
  readonly label: string;
  readonly reply: Reply;
  readonly kind: NoticeKind;
  readonly message: string;
}

const RESERVATION_FAILURES: readonly ReservationFailure[] = [
  {
    label: '409 recette déjà partagée',
    reply: recipeNotPrivate,
    kind: 'warning',
    message: 'Seule une recette privée peut être réservée à un groupe.',
  },
  {
    label: '422 groupe indisponible',
    reply: groupUnavailable,
    kind: 'error',
    message: 'Ce groupe n’est plus disponible.',
  },
  ...WRITE_FAILURES.filter(({ status }) => [401, 403, 429, 500, 0].includes(status)),
];

describe('ReserveDialog — échecs', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it.each(RESERVATION_FAILURES)(
    'notifie un échec $label : dialogue fermé, recette toujours privée, focus sur « Réserver à un groupe »',
    async ({ reply, kind, message }) => {
      const fiche = await openVisibilityFiche(CARNET);

      await fiche.reserve('Famille Martin', reply);

      expect(fiche.notices()).toEqual([{ kind, text: message }]);
      expect(fiche.view.queryAllByRole('dialog', { name: RESERVE })).toEqual([]);
      expect(fiche.badges()).toEqual(['Privée']);
      expect(await fiche.statement()).toBe(PRIVATE_STATEMENT);
      expect(await fiche.actions()).toEqual([PUBLISH, RESERVE]);
      expect(fiche.shownInCatalogue('r-1')?.visibility).toEqual({ kind: 'private' });
      expect(document.activeElement).toBe(await fiche.action(RESERVE));
    },
  );

  it('signale une recette disparue (404), ferme la fiche et la retire du catalogue', async () => {
    const fiche = await openVisibilityFiche(CARNET);

    await fiche.reserve('Famille Martin', recipeGone);

    expect(fiche.notices()).toEqual([{ kind: 'warning', text: 'Cette recette n’existe plus.' }]);
    expect(fiche.ficheTitle()).toBeNull();
    expect(fiche.catalogue().map((recipe) => recipe.id)).toEqual(['r-2']);
  });
});

const DIALOG_STATES: readonly {
  readonly state: string;
  readonly reach: (fiche: VisibilityFiche) => Promise<unknown>;
}[] = [
  { state: 'groupes proposés', reach: (fiche) => fiche.openReservation() },
  {
    state: 'erreur « Choisissez un groupe. »',
    reach: async (fiche) => {
      const { submit } = await fiche.openReservation();
      await userEvent.click(submit());
      await fiche.settle();
    },
  },
  { state: 'aucun groupe', reach: (fiche) => fiche.openReservation(groupsServed([])) },
  {
    state: 'lecture des groupes en échec',
    reach: (fiche) => fiche.openReservation(groupsReadFailed),
  },
];

describe('ReserveDialog — accessibilité', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it.each(DIALOG_STATES)(
    'ne présente aucune violation WCAG 2.2 AA détectable par axe, dialogue ouvert : $state',
    async ({ reach }) => {
      const fiche = await openVisibilityFiche(CARNET);
      await reach(fiche);
      TestBed.tick();

      const results = await axe.run(fiche.root, AXE_OPTIONS);

      expect(fiche.view.getAllByRole('combobox', { name: GROUP_FIELD })).toHaveLength(1);
      expect(
        results.violations.map(
          (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
        ),
      ).toEqual([]);
    },
  );
});
