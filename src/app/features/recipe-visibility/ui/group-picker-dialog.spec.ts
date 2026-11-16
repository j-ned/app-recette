import { TestBed } from '@angular/core/testing';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { openedAsModal } from '../../../../testing/dialog-polyfill';
import type { NoticeKind } from '../../../core/notifications/notice';
import type { Reply } from '../../auth/testing/auth-page.harness';
import { isGroupsRead } from '../../groups/testing/groups-http';
import { COPYABLE, aPrivateRecipe, aRecipe } from '../../recipes/testing/recipe.builder';
import { WRITE_FAILURES } from '../../recipes/testing/write-failures';
import {
  COPY,
  COPY_SUBMIT,
  COPYABLE_DEMO,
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
  copiedFrom,
  reservedFrom,
} from '../testing/visibility-fiche';
import {
  groupUnavailable,
  photoUnavailable,
  recipeGone,
  recipeHidden,
  recipeNotPrivate,
  recipeNotPublic,
} from '../testing/visibility-http';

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

describe('GroupPickerDialog en réservation — ouverture', () => {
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

  it('n’ajoute aucune explication au dialogue de réservation', async () => {
    const fiche = await openVisibilityFiche(CARNET);

    const { dialog } = await fiche.openReservation();

    expect(fiche.describedTexts(dialog)).toEqual([]);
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

describe('GroupPickerDialog en réservation — validation', () => {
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

describe('GroupPickerDialog en réservation — réserver', () => {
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

interface PickerFailure {
  readonly label: string;
  readonly reply: Reply;
  readonly kind: NoticeKind;
  readonly message: string;
}

const RESERVATION_FAILURES: readonly PickerFailure[] = [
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

describe('GroupPickerDialog en réservation — échecs', () => {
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

describe('GroupPickerDialog en réservation — accessibilité', () => {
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

const TARTE = aRecipe({ id: 'r-1', title: 'Tarte publique', canEdit: true, ...COPYABLE });
const TARTE_COPY = copiedFrom(TARTE, 'r-copie');
const SECOND_COPY = copiedFrom(TARTE, 'r-copie-2');

const COPY_EXPLANATION =
  'La copie ne sera visible que des membres du groupe. La recette publique reste inchangée, avec ses commentaires, ses votes et ses favoris.';
const PUBLIC_STATEMENT = 'Visible de tous';
const COPIED = { kind: 'success', text: `Recette copiée dans ${quoted('Famille Martin')}.` };

describe('GroupPickerDialog en copie — ouverture', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('ouvre en modale le dialogue « Copier dans un groupe », focus sur le choix du groupe', async () => {
    const fiche = await openVisibilityFiche(TARTE);

    const { dialog, inside, field } = await fiche.openCopy();

    expect(openedAsModal(dialog)).toBe(true);
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(inside.getByRole('heading', { name: COPY })).toBeTruthy();
    expect(document.activeElement).toBe(field());
    expect(fiche.namesOf(inside.getAllByRole('button'))).toEqual([COPY_SUBMIT, 'Annuler']);
  });

  it('explique au dialogue que la copie est réservée au groupe et que l’originale reste inchangée', async () => {
    const fiche = await openVisibilityFiche(TARTE);

    const { dialog } = await fiche.openCopy();

    expect(fiche.describedTexts(dialog)).toEqual([COPY_EXPLANATION]);
  });

  it('propose les groupes de l’autrice triés par nom, aucun n’étant choisi d’avance', async () => {
    const fiche = await openVisibilityFiche(TARTE);

    const { groupOptions, chosen, described } = await fiche.openCopy();

    expect(groupOptions()).toEqual(['Famille Martin', 'Les cousins']);
    expect(chosen()).toEqual(['']);
    expect(described()).toEqual([]);
  });

  it('ne lit les groupes qu’une fois le dialogue de copie demandé', async () => {
    const fiche = await openVisibilityFiche(TARTE);
    await fiche.settle();
    const before = fiche.groupsReads();

    await userEvent.click(await fiche.action(COPY));
    const reads = fiche.groupsReads();
    for (const read of reads) read.flush([FAMILLE_GROUP]);
    await fiche.settle();

    expect([before.length, reads.length]).toEqual([0, 1]);
  });

  it('s’ouvre au clavier depuis « Copier dans un groupe »', async () => {
    const fiche = await openVisibilityFiche(TARTE);
    const opener = await fiche.action(COPY);

    opener.focus();
    await userEvent.keyboard('{Enter}');
    groupsServed([FAMILLE_GROUP])(await fiche.nextRequest(isGroupsRead));
    await fiche.settle();

    const { field } = await fiche.copyDialog(opener);
    expect(document.activeElement).toBe(field());
  });

  it('invite à rejoindre ou créer un groupe quand l’autrice n’en a aucun, sans rien envoyer', async () => {
    const fiche = await openVisibilityFiche(TARTE);
    const { dialog, groupOptions, described, links, submit } = await fiche.openCopy(
      groupsServed([]),
    );
    const help = described();

    await userEvent.click(submit());
    await fiche.settle();

    expect(groupOptions()).toEqual([]);
    expect(help).toEqual([NO_GROUP_HELP]);
    expect(links().map((link) => link.getAttribute('href'))).toEqual(['/groupes']);
    expect(fiche.copies()).toEqual([]);
    expect(fiche.view.queryAllByRole('dialog', { name: COPY })).toEqual([dialog]);
  });

  it('dit dans le dialogue que les groupes n’ont pas pu être lus, sans toast ni envoi', async () => {
    const fiche = await openVisibilityFiche(TARTE);
    const { groupOptions, described, submit } = await fiche.openCopy(groupsReadFailed);
    const help = described();

    await userEvent.click(submit());
    await fiche.settle();

    expect(groupOptions()).toEqual([]);
    expect(help).toEqual([READ_FAILURE]);
    expect(fiche.notices()).toEqual([]);
    expect(fiche.copies()).toEqual([]);
  });

  it('exige un groupe : erreur décrivant le champ, champ invalide et focalisé, aucune requête', async () => {
    const fiche = await openVisibilityFiche(TARTE);
    const { dialog, field, described, submit } = await fiche.openCopy();

    await userEvent.click(submit());
    await fiche.settle();

    expect(described()).toEqual([GROUP_REQUIRED]);
    expect(field().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(field());
    expect(fiche.copies()).toEqual([]);
    expect(fiche.view.queryAllByRole('dialog', { name: COPY })).toEqual([dialog]);
  });
});

describe('GroupPickerDialog en copie — copier', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('copie la recette dans le groupe choisi : corps envoyé, dialogue fermé, toast, copie en tête du catalogue', async () => {
    const fiche = await openVisibilityFiche(TARTE);

    const { request } = await fiche.copy('Famille Martin', fiche.copied(TARTE_COPY));

    expect(request.request.body).toEqual({ groupId: FAMILLE_GROUP.id });
    expect(fiche.view.queryAllByRole('dialog', { name: COPY })).toEqual([]);
    expect(fiche.notices()).toEqual([COPIED]);
    expect(fiche.catalogue().map((recipe) => recipe.id)).toEqual(['r-copie', 'r-1', 'r-2']);
    expect(fiche.shownInCatalogue('r-copie')?.visibility).toEqual(TARTE_COPY.visibility);
    expect(fiche.shownInCatalogue('r-1')?.visibility).toEqual({ kind: 'public' });
    expect(fiche.changes()).toEqual([]);
  });

  it('reste sur la fiche de l’originale, toujours publique et sans badge', async () => {
    const fiche = await openVisibilityFiche(TARTE);

    await fiche.copy('Famille Martin', fiche.copied(TARTE_COPY));

    expect(fiche.shownRecipeId()).toBe('r-1');
    expect(fiche.ficheTitle()).not.toBeNull();
    expect(fiche.badges()).toEqual([]);
    expect(await fiche.statement()).toBe(PUBLIC_STATEMENT);
    expect(await fiche.actions()).toEqual([COPY]);
  });

  it('rend le focus à « Copier dans un groupe » après la copie', async () => {
    const fiche = await openVisibilityFiche(TARTE);

    await fiche.copy('Famille Martin', fiche.copied(TARTE_COPY));

    expect(document.activeElement).toBe(await fiche.action(COPY));
  });

  it('copie une seconde fois la même recette dans le même groupe', async () => {
    const fiche = await openVisibilityFiche(TARTE);
    const first = await fiche.copy('Famille Martin', fiche.copied(TARTE_COPY));

    const second = await fiche.copy('Famille Martin', fiche.copied(SECOND_COPY));

    expect(second.request).not.toBe(first.request);
    expect(second.request.request.body).toEqual({ groupId: FAMILLE_GROUP.id });
    expect(fiche.copies()).toEqual([]);
    expect(fiche.catalogue().map((recipe) => recipe.id)).toEqual([
      'r-copie-2',
      'r-copie',
      'r-1',
      'r-2',
    ]);
    // Un toast identique est relancé, pas empilé.
    expect(fiche.notices()).toEqual([COPIED]);
  });

  it('n’envoie qu’une copie pour un double clic', async () => {
    const fiche = await openVisibilityFiche(TARTE);
    const { choose, submit } = await fiche.openCopy();
    await choose('Famille Martin');

    await userEvent.dblClick(submit());
    fiche.copied(TARTE_COPY)(await fiche.copyRequest());
    await fiche.settle();

    expect(fiche.copies()).toEqual([]);
    expect(fiche.notices()).toEqual([COPIED]);
    expect(fiche.catalogue().map((recipe) => recipe.id)).toEqual(['r-copie', 'r-1', 'r-2']);
  });

  it.each([
    {
      way: '« Annuler »',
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
    'ferme sans rien copier par $way, fiche ouverte, focus rendu à « Copier dans un groupe »',
    async ({ dismiss }) => {
      const fiche = await openVisibilityFiche(TARTE);
      const { opener, dialog, choose } = await fiche.openCopy();
      await choose('Famille Martin');

      await dismiss(dialog);
      await fiche.settle();

      expect(fiche.view.queryAllByRole('dialog', { name: COPY })).toEqual([]);
      expect(fiche.ficheTitle()).not.toBeNull();
      expect(fiche.copies()).toEqual([]);
      expect(fiche.notices()).toEqual([]);
      expect(fiche.catalogue().map((recipe) => recipe.id)).toEqual(['r-1', 'r-2']);
      expect(document.activeElement).toBe(opener);
    },
  );
});

const COPY_FAILURES: readonly PickerFailure[] = [
  {
    label: '409 recette non publique',
    reply: recipeNotPublic,
    kind: 'warning',
    message: 'Seule une recette publique peut être copiée dans un groupe.',
  },
  {
    label: '409 recette masquée',
    reply: recipeHidden,
    kind: 'warning',
    message: 'Une recette masquée ne peut pas être copiée.',
  },
  {
    label: '422 photo introuvable',
    reply: photoUnavailable,
    kind: 'error',
    message: 'La photo de cette recette est introuvable : la copie n’a pas été faite.',
  },
  {
    label: '422 groupe indisponible',
    reply: groupUnavailable,
    kind: 'error',
    message: 'Ce groupe n’est plus disponible.',
  },
  ...WRITE_FAILURES.filter(({ status }) => [401, 403, 429, 500, 0].includes(status)),
];

describe('GroupPickerDialog en copie — échecs', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it.each(COPY_FAILURES)(
    'notifie un échec $label : dialogue fermé, rien de copié, focus sur « Copier dans un groupe »',
    async ({ reply, kind, message }) => {
      const fiche = await openVisibilityFiche(TARTE);

      await fiche.copy('Famille Martin', reply);

      expect(fiche.notices()).toEqual([{ kind, text: message }]);
      expect(fiche.view.queryAllByRole('dialog', { name: COPY })).toEqual([]);
      expect(fiche.catalogue().map((recipe) => recipe.id)).toEqual(['r-1', 'r-2']);
      expect(fiche.badges()).toEqual([]);
      expect(await fiche.statement()).toBe(PUBLIC_STATEMENT);
      expect(await fiche.actions()).toEqual([COPY]);
      expect(document.activeElement).toBe(await fiche.action(COPY));
    },
  );

  it('signale une recette disparue (404), ferme la fiche et la retire du catalogue', async () => {
    const fiche = await openVisibilityFiche(TARTE);

    await fiche.copy('Famille Martin', recipeGone);

    expect(fiche.notices()).toEqual([{ kind: 'warning', text: 'Cette recette n’existe plus.' }]);
    expect(fiche.ficheTitle()).toBeNull();
    expect(fiche.catalogue().map((recipe) => recipe.id)).toEqual(['r-2']);
  });

  it('accepte une nouvelle copie après un échec', async () => {
    const fiche = await openVisibilityFiche(TARTE);
    await fiche.copy('Famille Martin', groupUnavailable);

    await fiche.copy('Famille Martin', fiche.copied(TARTE_COPY));

    expect(fiche.notices().at(-1)).toEqual(COPIED);
    expect(fiche.catalogue().map((recipe) => recipe.id)).toEqual(['r-copie', 'r-1', 'r-2']);
  });
});

const COPY_DIALOG_STATES: readonly {
  readonly state: string;
  readonly reach: (fiche: VisibilityFiche) => Promise<unknown>;
}[] = [
  { state: 'groupes proposés', reach: (fiche) => fiche.openCopy() },
  {
    state: 'erreur « Choisissez un groupe. »',
    reach: async (fiche) => {
      const { submit } = await fiche.openCopy();
      await userEvent.click(submit());
      await fiche.settle();
    },
  },
  { state: 'aucun groupe', reach: (fiche) => fiche.openCopy(groupsServed([])) },
];

describe('GroupPickerDialog en copie — accessibilité', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it.each(COPY_DIALOG_STATES)(
    'ne présente aucune violation WCAG 2.2 AA détectable par axe, dialogue de copie ouvert : $state',
    async ({ reach }) => {
      const fiche = await openVisibilityFiche(TARTE);
      await reach(fiche);
      TestBed.tick();

      const results = await axe.run(fiche.root, AXE_OPTIONS);

      expect(fiche.view.getAllByRole('dialog', { name: COPY })).toHaveLength(1);
      expect(
        results.violations.map(
          (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
        ),
      ).toEqual([]);
    },
  );
});

const DEMO_COPY = copiedFrom(COPYABLE_DEMO, 'r-copie');

describe('GroupPickerDialog en copie — recette de démonstration', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('copie la démonstration dans le groupe choisi : copie éditable en tête du catalogue, toast, fiche restée sur la démonstration', async () => {
    const fiche = await openVisibilityFiche(COPYABLE_DEMO);

    const { request } = await fiche.copy('Famille Martin', fiche.copied(DEMO_COPY));

    expect(request.request.method).toBe('POST');
    expect(request.request.url).toBe('/api/recipes/r-1/copies');
    expect(request.request.body).toEqual({ groupId: FAMILLE_GROUP.id });
    expect(fiche.view.queryAllByRole('dialog', { name: COPY })).toEqual([]);
    expect(fiche.notices()).toEqual([COPIED]);
    expect(fiche.catalogue().map((recipe) => recipe.id)).toEqual(['r-copie', 'r-1', 'r-2']);
    expect(fiche.shownInCatalogue('r-copie')).toMatchObject({
      canEdit: true,
      visibility: DEMO_COPY.visibility,
    });
    expect(fiche.shownInCatalogue('r-1')?.visibility).toEqual({ kind: 'public' });
    expect(fiche.shownRecipeId()).toBe('r-1');
    expect(fiche.badges()).toEqual([]);
    expect(await fiche.statement()).toBe(PUBLIC_STATEMENT);
    expect(await fiche.actions()).toEqual([COPY]);
    expect(document.activeElement).toBe(await fiche.action(COPY));
  });

  it('invite une personne sans groupe à en rejoindre ou en créer un, sans rien envoyer', async () => {
    const fiche = await openVisibilityFiche(COPYABLE_DEMO);
    const { groupOptions, described, links, submit } = await fiche.openCopy(groupsServed([]));
    const help = described();

    await userEvent.click(submit());
    await fiche.settle();

    expect(groupOptions()).toEqual([]);
    expect(help).toEqual([NO_GROUP_HELP]);
    expect(links().map((link) => link.getAttribute('href'))).toEqual(['/groupes']);
    expect(fiche.copies()).toEqual([]);
  });

  it('ne présente aucune violation WCAG 2.2 AA détectable par axe, dialogue de copie ouvert sur une démonstration', async () => {
    const fiche = await openVisibilityFiche(COPYABLE_DEMO);
    await fiche.openCopy();
    TestBed.tick();

    const results = await axe.run(fiche.root, AXE_OPTIONS);

    expect(fiche.view.getAllByRole('dialog', { name: COPY })).toHaveLength(1);
    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});
