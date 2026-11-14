import { TestBed } from '@angular/core/testing';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { toastStackOf } from '../../../core/notifications/testing/toast-stack';
import { openAccountApp } from '../../account/testing/account-app.harness';
import { refuse } from '../../auth/testing/auth-page.harness';
import { aSessionBody } from '../../auth/testing/session-body.builder';
import { asDialog, openedAsModal } from '../../../../testing/dialog-polyfill';
import {
  type GroupSummaryBody,
  aGroupDetail,
  aGroupSummary,
  groupCreated,
  groupProblem,
  groupsList,
  isGroupCreation,
  isGroupsRead,
  serveJson,
} from '../testing/groups-http';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;

const ANA_SESSION = aSessionBody({ id: 'user-ana', name: 'Ana Lefèvre' });

const JEUDI = aGroupSummary({
  id: '0b7d3c1a-5e6f-4a7b-9c8d-1e2f3a4b5c6d',
  name: 'Amis du jeudi',
  memberCount: 12,
  role: 'member',
});
const FAMILLE = aGroupSummary({
  id: '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d',
  name: 'Famille Martin',
  memberCount: 3,
  role: 'owner',
});
const VOISINS = aGroupSummary({
  id: '9a8b7c6d-5e4f-4321-a0b1-c2d3e4f5a6b7',
  name: 'Voisins',
  memberCount: 30,
  role: 'member',
});
const CARD_TEXTS = [
  'Amis du jeudi',
  'Famille Martin',
  'Voisins',
  '3 membres',
  '12 membres',
  '30 membres',
  'Propriétaire',
  'Membre',
] as const;

const NEW_GROUP_ID = '3c2d1e0f-9a8b-4c7d-b6e5-f4a3b2c1d0e9';
const READ_FAILURE = 'La liste de vos groupes n’a pas pu être chargée.';
const NAME_REQUIRED = 'Saisissez le nom du groupe.';
const NAME_TOO_LONG = 'Le nom ne doit pas dépasser 60 caractères.';
const DESCRIPTION_TOO_LONG = 'La description ne doit pas dépasser 280 caractères.';
const JOIN_HELP = 'Pour rejoindre un groupe, ouvrez le lien d’invitation reçu.';

const normalized = (element: Element): string => element.textContent.replace(/\s+/g, ' ').trim();

const textsIn = (item: HTMLElement): string[] =>
  CARD_TEXTS.filter((text) => within(item).queryByText(text, { exact: true }) !== null);

const openGroups = async (groups: readonly GroupSummaryBody[] = [JEUDI, FAMILLE, VOISINS]) => {
  const app = await openAccountApp('/groupes', ANA_SESSION, [groupsList(groups)]);
  const items = () => within(app.main().getByRole('list')).getAllByRole('listitem');
  const status = () => app.main().getByRole('status');
  const opener = () => app.main().getByRole('button', { name: 'Créer un groupe' });
  const dialogs = () => app.view.queryAllByRole('dialog');
  const toasts = (): string[] => {
    const list = toastStackOf(app.root).queryByRole('list', { name: 'Notifications' });
    return list === null ? [] : within(list).getAllByRole('listitem').map(normalized);
  };
  const creationRequests = () => {
    TestBed.tick();
    return app.httpMock.match(isGroupCreation);
  };
  const openCreation = async () => {
    await userEvent.click(opener());
    await app.settle();
    const dialog = asDialog(app.view.getByRole('dialog', { name: 'Créer un groupe' }));
    const inside = within(dialog);
    const name = () => inside.getByRole('textbox', { name: 'Nom' });
    const description = () => inside.getByRole('textbox', { name: 'Description' });
    const submit = () => inside.getByRole('button', { name: 'Créer le groupe' });
    return { dialog, inside, name, description, submit };
  };
  return { ...app, items, status, opener, dialogs, toasts, creationRequests, openCreation };
};

describe('GroupsPage — /groupes', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('envoie un visiteur se connecter avec /groupes en retour', async () => {
    const { router } = await openAccountApp('/groupes', null);

    expect(router.url).toBe('/connexion?returnUrl=%2Fgroupes');
  });

  it('ramène le visiteur sur Mes groupes une fois connecté', async () => {
    const { router, main, signInAs } = await openAccountApp('/groupes', null);

    await signInAs(ANA_SESSION, [groupsList([FAMILLE])]);

    expect(router.url).toBe('/groupes');
    expect(main().getByRole('heading', { level: 1, name: 'Mes groupes' })).toBeTruthy();
  });

  it('a pour seul titre de niveau 1 Mes groupes, qui reçoit le focus à l’arrivée', async () => {
    const { main, router } = await openGroups();

    expect(router.url).toBe('/groupes');
    expect(main().getAllByRole('heading', { level: 1 }).map(normalized)).toEqual(['Mes groupes']);
    expect(document.activeElement).toBe(
      main().getByRole('heading', { level: 1, name: 'Mes groupes' }),
    );
  });

  it('liste mes groupes dans l’ordre reçu, avec nombre de membres et rôle, chacun menant à sa page', async () => {
    const { items } = await openGroups([JEUDI, FAMILLE, VOISINS]);

    expect(
      items().map((item) => [within(item).getByRole('link').getAttribute('href'), textsIn(item)]),
    ).toEqual([
      [`/groupes/${JEUDI.id}`, ['Amis du jeudi', '12 membres', 'Membre']],
      [`/groupes/${FAMILLE.id}`, ['Famille Martin', '3 membres', 'Propriétaire']],
      [`/groupes/${VOISINS.id}`, ['Voisins', '30 membres', 'Membre']],
    ]);
  });

  it('ouvre la page d’un groupe depuis son lien, nommé par le groupe', async () => {
    const { main, router } = await openGroups([JEUDI, FAMILLE]);

    await userEvent.click(main().getByRole('link', { name: /^Famille Martin/ }));

    await vi.waitFor(() => {
      expect(router.url).toBe(`/groupes/${FAMILLE.id}`);
    });
  });

  it.each([
    [[FAMILLE], '1 groupe'],
    [[JEUDI, FAMILLE, VOISINS], '3 groupes'],
  ])('annonce le nombre de groupes', async (groups, announced) => {
    const { status } = await openGroups(groups);

    expect(normalized(status())).toBe(announced);
  });

  it('annonce l’état vide avec Créer un groupe et l’aide pour rejoindre', async () => {
    const { main, status } = await openGroups([]);

    expect(normalized(status())).toBe('Vous ne faites partie d’aucun groupe.');
    expect(main().queryByRole('list')).toBeNull();
    expect(main().getAllByRole('button', { name: 'Créer un groupe' })).toHaveLength(1);
    expect(main().getByText(JOIN_HELP)).toBeTruthy();
  });

  it('propose une seule action Créer un groupe quand la liste est remplie', async () => {
    const { main } = await openGroups([FAMILLE]);

    expect(main().getAllByRole('button', { name: 'Créer un groupe' })).toHaveLength(1);
  });

  it('affiche l’erreur de lecture sans toast, puis relit la liste sur Réessayer', async () => {
    const app = await openAccountApp('/groupes', ANA_SESSION, [
      {
        request: isGroupsRead,
        reply: refuse(500, { type: 'about:blank', title: 'Erreur interne', status: 500 }),
      },
    ]);

    expect(app.main().getByText(READ_FAILURE)).toBeTruthy();
    expect(app.main().queryByRole('list')).toBeNull();
    expect(toastStackOf(app.root).queryByRole('list', { name: 'Notifications' })).toBeNull();

    await userEvent.click(app.main().getByRole('button', { name: 'Réessayer' }));
    await app.respond({ request: isGroupsRead, reply: serveJson([FAMILLE]) });

    expect(app.main().queryByText(READ_FAILURE)).toBeNull();
    expect(within(app.main().getByRole('list')).getAllByRole('listitem')).toHaveLength(1);
  });

  it('n’a aucune violation axe', async () => {
    const { root, router } = await openGroups();

    const results = await axe.run(root, AXE_OPTIONS);

    expect(router.url).toBe('/groupes');
    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });

  it('n’a aucune violation axe dans l’état vide', async () => {
    const { root, status } = await openGroups([]);

    const results = await axe.run(root, AXE_OPTIONS);

    expect(normalized(status())).toBe('Vous ne faites partie d’aucun groupe.');
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });

  describe('créer un groupe', () => {
    it('ouvre le dialogue Créer un groupe en modale, focus sur le nom, compteurs annoncés', async () => {
      const app = await openGroups();

      const { dialog, inside, name, description } = await app.openCreation();

      expect(openedAsModal(dialog)).toBe(true);
      expect(document.activeElement).toBe(name());
      expect(inside.getByRole('textbox', { name: 'Nom', description: /0\/60/ })).toBe(name());
      expect(inside.getByRole('textbox', { name: 'Description', description: /0\/280/ })).toBe(
        description(),
      );
      expect(inside.getAllByRole('button').map(normalized)).toEqual(['Créer le groupe', 'Annuler']);
    });

    it('compte les caractères du nom et de la description', async () => {
      const app = await openGroups();
      const { inside, name, description } = await app.openCreation();

      await userEvent.type(name(), 'Les Dupont');
      await userEvent.type(description(), 'Recettes');

      expect(inside.getByRole('textbox', { name: 'Nom', description: /10\/60/ })).toBe(name());
      expect(inside.getByRole('textbox', { name: 'Description', description: /8\/280/ })).toBe(
        description(),
      );
    });

    it('exige un nom : erreur sous le champ, champ invalide et focalisé, aucune requête', async () => {
      const app = await openGroups();
      const { dialog, inside, name, submit } = await app.openCreation();

      await userEvent.click(submit());
      await app.settle();

      expect(name().getAttribute('aria-invalid')).toBe('true');
      expect(
        inside.getByRole('textbox', { name: 'Nom', description: new RegExp(NAME_REQUIRED) }),
      ).toBe(name());
      expect(document.activeElement).toBe(name());
      expect(app.creationRequests()).toEqual([]);
      expect(app.dialogs()).toEqual([dialog]);
    });

    it.each([
      ['un nom fait d’espaces', 'Nom', '   ', NAME_REQUIRED],
      ['un nom de 61 caractères', 'Nom', 'a'.repeat(61), NAME_TOO_LONG],
      ['une description de 281 caractères', 'Description', 'a'.repeat(281), DESCRIPTION_TOO_LONG],
    ])('refuse %s sans envoyer de requête', async (_case, field, typed, message) => {
      const app = await openGroups();
      const { dialog, inside, name, submit } = await app.openCreation();
      if (field === 'Description') await userEvent.type(name(), 'Les Dupont');

      await userEvent.click(inside.getByRole('textbox', { name: field }));
      await userEvent.paste(typed);
      await userEvent.click(submit());
      await app.settle();

      const invalid = inside.getByRole('textbox', { name: field });
      expect(invalid.getAttribute('aria-invalid')).toBe('true');
      expect(inside.getByRole('textbox', { name: field, description: new RegExp(message) })).toBe(
        invalid,
      );
      expect(document.activeElement).toBe(invalid);
      expect(app.creationRequests()).toEqual([]);
      expect(app.dialogs()).toEqual([dialog]);
    });

    it('accepte un nom de 60 caractères et une description de 280', async () => {
      const app = await openGroups();
      const { name, description, submit } = await app.openCreation();

      await userEvent.click(name());
      await userEvent.paste('n'.repeat(60));
      await userEvent.click(description());
      await userEvent.paste('d'.repeat(280));
      await userEvent.click(submit());
      const creation = await app.pending(isGroupCreation);

      expect(creation.request.body).toEqual({ name: 'n'.repeat(60), description: 'd'.repeat(280) });
    });

    it('envoie le nom rogné et une description laissée vide comme absente', async () => {
      const app = await openGroups();
      const { name, submit } = await app.openCreation();

      await userEvent.type(name(), '  Les Dupont  ');
      await userEvent.click(submit());
      const creation = await app.pending(isGroupCreation);

      expect(creation.request.body).toEqual({ name: 'Les Dupont', description: null });
    });

    it('crée le groupe : toast de succès et arrivée sur la page du groupe', async () => {
      const app = await openGroups();
      const { name, description, submit } = await app.openCreation();
      await userEvent.type(name(), 'Les Dupont');
      await userEvent.type(description(), 'Recettes de famille');
      await userEvent.click(submit());

      groupCreated(
        aGroupDetail({ id: NEW_GROUP_ID, name: 'Les Dupont', description: 'Recettes de famille' }),
      )(await app.pending(isGroupCreation));

      await vi.waitFor(() => {
        TestBed.tick();
        expect(app.router.url).toBe(`/groupes/${NEW_GROUP_ID}`);
        expect(app.toasts()).toEqual(['Succès : Groupe « Les Dupont » créé.']);
      });
      expect(app.dialogs()).toEqual([]);
    });

    it('ferme le dialogue sur 409 avec le toast du quota, reste sur Mes groupes, focus rendu à Créer un groupe', async () => {
      const app = await openGroups();
      const opener = app.opener();
      const { name, submit } = await app.openCreation();
      await userEvent.type(name(), 'Onzième groupe');
      await userEvent.click(submit());

      groupProblem(
        409,
        'GROUP_QUOTA_REACHED',
        'Nombre maximal de groupes atteint',
      )(await app.pending(isGroupCreation));

      await vi.waitFor(() => {
        TestBed.tick();
        expect(app.dialogs()).toEqual([]);
        expect(app.toasts()).toEqual(['Avertissement : Vous faites déjà partie de 10 groupes.']);
      });
      expect(app.router.url).toBe('/groupes');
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
    ])('annule sans requête par %s, focus rendu à Créer un groupe', async (_way, dismiss) => {
      const app = await openGroups();
      const opener = app.opener();
      const { dialog, name } = await app.openCreation();
      await userEvent.type(name(), 'Les Dupont');

      await dismiss(dialog);
      await app.settle();

      expect(app.dialogs()).toEqual([]);
      expect(app.creationRequests()).toEqual([]);
      expect(app.toasts()).toEqual([]);
      expect(document.activeElement).toBe(opener);
    });

    it('n’a aucune violation axe, dialogue de création ouvert', async () => {
      const app = await openGroups();
      const { dialog } = await app.openCreation();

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
