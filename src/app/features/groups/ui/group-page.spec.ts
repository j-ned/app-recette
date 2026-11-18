import { TestBed } from '@angular/core/testing';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import type { GroupDetail } from '../../../core/models/group.model';
import { toastStackOf } from '../../../core/notifications/testing/toast-stack';
import { openAccountApp } from '../../account/testing/account-app.harness';
import { refuse } from '../../auth/testing/auth-page.harness';
import { aSessionBody } from '../../auth/testing/session-body.builder';
import { asDialog, openedAsModal } from '../../../../testing/dialog-polyfill';
import {
  ANA,
  ANA_SESSION,
  AXE_OPTIONS,
  BOB,
  BOB_SESSION,
  CLEO,
  GROUP_ID,
  GROUP_URL,
  catalogueReadsAfter,
  compact,
  familleSeenBy,
  isCatalogueRead,
  normalized,
  notFound,
  openGroup,
  recordRequests,
} from '../testing/group-page.harness';
import {
  aGroupDetail,
  aGroupSummary,
  groupLeft,
  groupProblem,
  groupsList,
  isGroupDeletion,
  isGroupLeave,
  isGroupRead,
  isGroupUpdate,
  isMemberRemoval,
  noContent,
  serveJson,
} from '../testing/groups-http';

const JEUDI_SUMMARY = aGroupSummary({
  id: '0b7d3c1a-5e6f-4a7b-9c8d-1e2f3a4b5c6d',
  name: 'Amis du jeudi',
  role: 'member',
});

const GONE = 'Avertissement : Ce groupe n’existe plus ou vous n’en faites plus partie.';
const READ_FAILURE = 'Ce groupe n’a pas pu être chargé.';
const OWNER_ONLY = 'Avertissement : Action réservée au propriétaire du groupe.';
const TOO_MANY = 'Avertissement : Trop de requêtes. Réessayez dans quelques instants.';
const NAME_REQUIRED = 'Saisissez le nom du groupe.';
const DESCRIPTION_TOO_LONG = 'La description ne doit pas dépasser 280 caractères.';
const tooManyRequests = refuse(429, {
  type: 'about:blank',
  title: 'Trop de requêtes',
  status: 429,
});

type GroupApp = Awaited<ReturnType<typeof openGroup>>;

const openEdition = async (app: GroupApp) => {
  await userEvent.click(app.main().getByRole('button', { name: 'Modifier' }));
  await app.settle();
  const dialog = asDialog(app.view.getByRole('dialog', { name: 'Modifier le groupe' }));
  const inside = within(dialog);
  const name = () => inside.getByRole('textbox', { name: 'Nom' });
  const description = () => inside.getByRole('textbox', { name: 'Description' });
  const submit = () => inside.getByRole('button', { name: 'Enregistrer' });
  return { dialog, inside, name, description, submit };
};

const updateRequests = (app: GroupApp) => {
  TestBed.tick();
  return app.httpMock.match(isGroupUpdate(GROUP_ID));
};

const valueOf = (element: HTMLElement): string =>
  element instanceof HTMLInputElement ? element.value : '';
describe('GroupPage — /groupes/:id', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  describe('consulter', () => {
    it('a pour seul titre de niveau 1 le nom du groupe, qui reçoit le focus à l’arrivée', async () => {
      const { main, router } = await openGroup(familleSeenBy(ANA));

      expect(router.url).toBe(GROUP_URL);
      expect(main().getAllByRole('heading', { level: 1 }).map(normalized)).toEqual([
        'Famille Martin',
      ]);
      expect(document.activeElement).toBe(
        main().getByRole('heading', { level: 1, name: 'Famille Martin' }),
      );
    });

    it('montre la description et les membres dans l’ordre reçu, avec rôle et date d’arrivée', async () => {
      const { main, rowTexts } = await openGroup(familleSeenBy(BOB), BOB_SESSION);

      expect(main().getByText('Les recettes du dimanche')).toBeTruthy();
      expect(main().getByRole('heading', { level: 2, name: 'Membres (3 sur 30)' })).toBeTruthy();
      expect(rowTexts()).toEqual(
        [
          'Ana Lefèvre Propriétaire Membre depuis le 3 octobre 2026 Écrire à Ana Lefèvre',
          'Bob Martin (vous) Membre Membre depuis le 1 novembre 2026',
          'Cléo Durand Membre Membre depuis le 15 novembre 2026 Écrire à Cléo Durand',
        ].map(compact),
      );
    });

    it('propose à la propriétaire de retirer chaque membre, nommé, sauf elle-même', async () => {
      const { main, rowTexts, removeButton } = await openGroup(familleSeenBy(ANA));

      expect(rowTexts()).toEqual(
        [
          'Ana Lefèvre (vous) Propriétaire Membre depuis le 3 octobre 2026',
          'Bob Martin Membre Membre depuis le 1 novembre 2026 Écrire à Bob Martin Retirer',
          'Cléo Durand Membre Membre depuis le 15 novembre 2026 Écrire à Cléo Durand Retirer',
        ].map(compact),
      );
      expect(main().getAllByRole('button', { name: 'Retirer' })).toEqual([
        removeButton('Bob Martin'),
        removeButton('Cléo Durand'),
      ]);
    });

    it('propose d’écrire à chaque autre membre, nommé, mais pas à soi-même', async () => {
      const { main, rows } = await openGroup(familleSeenBy(BOB), BOB_SESSION);
      const writeLinks = main().getAllByRole('link', { name: /^Écrire à / });

      expect(writeLinks.map((link) => [normalized(link), link.getAttribute('href')])).toEqual([
        ['Écrire à Ana Lefèvre', '/messages/ecrire/user-ana'],
        ['Écrire à Cléo Durand', '/messages/ecrire/user-cleo'],
      ]);
      expect(main().getByRole('link', { name: 'Écrire à Cléo Durand' })).toBe(writeLinks[1]);
      expect(rows().map((row) => within(row).queryByRole('link') !== null)).toEqual([
        true,
        false,
        true,
      ]);
    });

    it('mène à l’écriture d’un message au membre choisi', async () => {
      const app = await openGroup(familleSeenBy(ANA));

      await userEvent.click(app.main().getByRole('link', { name: 'Écrire à Bob Martin' }));
      const open = await app.pending(
        (req) => req.method === 'POST' && req.url === '/api/conversations',
      );

      expect(app.router.url).toBe('/messages/ecrire/user-bob');
      expect(open.request.body).toEqual({ recipientId: 'user-bob' });
      open.flush(
        { type: 'about:blank', title: 'Destinataire indisponible', status: 422 },
        {
          status: 422,
          statusText: 'Refus',
        },
      );
      await app.settle();
    });

    it('un membre ne voit ni Retirer, ni Inviter, ni Modifier, ni Supprimer : seulement Quitter le groupe', async () => {
      const { main } = await openGroup(familleSeenBy(BOB), BOB_SESSION);

      expect(main().getAllByRole('button').map(normalized)).toEqual(['Quitter le groupe']);
      expect(main().queryByRole('heading', { name: 'Inviter' })).toBeNull();
    });

    it('affiche Groupe introuvable sur 404, sans rien du groupe, avec un lien vers Mes groupes', async () => {
      const app = await openAccountApp(GROUP_URL, ANA_SESSION, [
        { request: isGroupRead(GROUP_ID), reply: notFound },
      ]);

      const title = app.main().getByRole('heading', { level: 1 });
      expect(app.main().getAllByRole('heading', { level: 1 }).map(normalized)).toEqual([
        'Groupe introuvable',
      ]);
      expect(document.activeElement).toBe(title);
      expect(app.main().queryByRole('list')).toBeNull();
      expect(app.main().queryAllByRole('button')).toEqual([]);
      expect(normalized(app.view.getByRole('main'))).not.toContain(GROUP_ID);
      expect(toastStackOf(app.root).queryByRole('list', { name: 'Notifications' })).toBeNull();

      await userEvent.click(app.main().getByRole('link', { name: 'Mes groupes' }));
      await app.respond(groupsList([JEUDI_SUMMARY]));

      expect(app.router.url).toBe('/groupes');
    });

    it('affiche l’erreur de lecture sans toast, puis relit le groupe sur Réessayer', async () => {
      const app = await openAccountApp(GROUP_URL, ANA_SESSION, [
        {
          request: isGroupRead(GROUP_ID),
          reply: refuse(500, { type: 'about:blank', title: 'Erreur interne', status: 500 }),
        },
      ]);

      expect(app.main().getByText(READ_FAILURE)).toBeTruthy();
      expect(app.main().queryByRole('list')).toBeNull();
      expect(toastStackOf(app.root).queryByRole('list', { name: 'Notifications' })).toBeNull();

      await userEvent.click(app.main().getByRole('button', { name: 'Réessayer' }));
      await app.respond({ request: isGroupRead(GROUP_ID), reply: serveJson(familleSeenBy(ANA)) });

      expect(app.main().queryByText(READ_FAILURE)).toBeNull();
      expect(app.main().getByRole('heading', { level: 1, name: 'Famille Martin' })).toBeTruthy();
      expect(within(app.main().getByRole('list')).getAllByRole('listitem')).toHaveLength(3);
    });
  });

  describe('quitter le groupe', () => {
    it.each([
      [
        'un membre',
        BOB,
        [ANA, BOB, CLEO],
        'Vous n’y aurez plus accès.',
        'left',
        'Succès : Vous avez quitté « Famille Martin ».',
      ],
      [
        'la propriétaire, qui transmet au membre le plus ancien',
        ANA,
        [ANA, BOB, CLEO],
        'La propriété passera à Bob Martin.',
        'left',
        'Succès : Vous avez quitté « Famille Martin ».',
      ],
      [
        'la dernière membre, qui supprime le groupe',
        ANA,
        [ANA],
        'Vous êtes le dernier membre : le groupe sera supprimé.',
        'group-deleted',
        'Succès : « Famille Martin » a été supprimé : vous en étiez le dernier membre.',
      ],
    ] as const)(
      'quitter après confirmation, pour %s : toast, retour à Mes groupes, focus sur le titre',
      async (_who, viewer, people, message, outcome, toast) => {
        const session = aSessionBody({ id: viewer.id, name: viewer.name });
        const app = await openGroup(familleSeenBy(viewer, people), session);
        const { dialog, inside } = await app.askToLeave();

        expect(openedAsModal(dialog)).toBe(true);
        expect(
          app.view.getByRole('alertdialog', {
            name: 'Quitter « Famille Martin » ?',
            description: message,
          }),
        ).toBe(dialog);

        await userEvent.click(inside.getByRole('button', { name: 'Quitter' }));
        await app.respond(
          { request: isGroupLeave(GROUP_ID), reply: groupLeft(outcome) },
          groupsList([JEUDI_SUMMARY]),
        );

        expect(app.confirmations()).toEqual([]);
        expect(app.router.url).toBe('/groupes');
        expect(app.toasts()).toEqual([toast]);
        expect(document.activeElement).toBe(
          app.main().getByRole('heading', { level: 1, name: 'Mes groupes' }),
        );
      },
    );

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
    ])(
      'annuler la confirmation par %s ne quitte pas et rend le focus au bouton',
      async (_way, dismiss) => {
        const app = await openGroup(familleSeenBy(BOB), BOB_SESSION);
        const { opener, dialog } = await app.askToLeave();

        await dismiss(dialog);
        await app.settle();

        app.httpMock.expectNone(isGroupLeave(GROUP_ID));
        expect(app.confirmations()).toEqual([]);
        expect(app.router.url).toBe(GROUP_URL);
        expect(app.toasts()).toEqual([]);
        expect(document.activeElement).toBe(opener);
      },
    );

    it('n’envoie qu’un départ quand on insiste pendant la requête', async () => {
      const app = await openGroup(familleSeenBy(BOB), BOB_SESSION);
      const { opener, inside } = await app.askToLeave();
      await userEvent.click(inside.getByRole('button', { name: 'Quitter' }));
      const leaving = await app.pending(isGroupLeave(GROUP_ID));

      await userEvent.click(opener);
      TestBed.tick();

      expect(app.confirmations()).toEqual([]);
      expect(app.httpMock.match(isGroupLeave(GROUP_ID))).toEqual([]);
      groupLeft('left')(leaving);
      await app.respond(groupsList([JEUDI_SUMMARY]));
      expect(app.router.url).toBe('/groupes');
    });

    it('404 pendant le départ : toast et retour à Mes groupes', async () => {
      const app = await openGroup(familleSeenBy(BOB), BOB_SESSION);
      const { inside } = await app.askToLeave();

      await userEvent.click(inside.getByRole('button', { name: 'Quitter' }));
      await app.respond(
        { request: isGroupLeave(GROUP_ID), reply: notFound },
        groupsList([JEUDI_SUMMARY]),
      );

      expect(app.router.url).toBe('/groupes');
      expect(app.toasts()).toEqual([GONE]);
    });

    it('429 pendant le départ : toast, reste sur la page, et le départ peut être redemandé', async () => {
      const app = await openGroup(familleSeenBy(BOB), BOB_SESSION);
      const { inside } = await app.askToLeave();

      await userEvent.click(inside.getByRole('button', { name: 'Quitter' }));
      await app.respond({
        request: isGroupLeave(GROUP_ID),
        reply: refuse(429, { type: 'about:blank', title: 'Trop de requêtes', status: 429 }),
      });

      expect(app.router.url).toBe(GROUP_URL);
      expect(app.toasts()).toEqual([
        'Avertissement : Trop de requêtes. Réessayez dans quelques instants.',
      ]);
      const again = await app.askToLeave();
      expect(app.confirmations()).toEqual([again.dialog]);
    });
  });

  describe('retirer un membre', () => {
    it('retirer un membre après confirmation : liste relue sans lui, toast, focus sur Membres', async () => {
      const app = await openGroup(familleSeenBy(ANA));
      const { dialog, inside } = await app.askToRemove('Bob Martin');

      expect(openedAsModal(dialog)).toBe(true);
      expect(app.view.getByRole('alertdialog', { name: 'Retirer Bob Martin du groupe ?' })).toBe(
        dialog,
      );

      await userEvent.click(inside.getByRole('button', { name: 'Retirer' }));
      await app.respond(
        { request: isMemberRemoval(GROUP_ID, BOB.id), reply: noContent },
        { request: isGroupRead(GROUP_ID), reply: serveJson(familleSeenBy(ANA, [ANA, CLEO])) },
      );

      expect(app.confirmations()).toEqual([]);
      expect(app.rows().map((row) => within(row).queryByText('Bob Martin'))).toEqual([null, null]);
      expect(app.rowTexts()).toEqual(
        [
          'Ana Lefèvre (vous) Propriétaire Membre depuis le 3 octobre 2026',
          'Cléo Durand Membre Membre depuis le 15 novembre 2026 Écrire à Cléo Durand Retirer',
        ].map(compact),
      );
      expect(app.toasts()).toEqual(['Succès : Bob Martin a été retiré du groupe.']);
      expect(document.activeElement).toBe(
        app.main().getByRole('heading', { level: 2, name: 'Membres (2 sur 30)' }),
      );
    });

    it('annuler le retrait ne retire personne et rend le focus au bouton Retirer du membre', async () => {
      const app = await openGroup(familleSeenBy(ANA));
      const { dialog } = await app.askToRemove('Cléo Durand');

      await userEvent.click(within(dialog).getByRole('button', { name: 'Annuler' }));
      await app.settle();

      app.httpMock.expectNone(isMemberRemoval(GROUP_ID, CLEO.id));
      expect(app.confirmations()).toEqual([]);
      expect(app.rows()).toHaveLength(3);
      expect(app.toasts()).toEqual([]);
      expect(document.activeElement).toBe(app.removeButton('Cléo Durand'));
    });

    it('404 pendant un retrait : reste sur le groupe, toast, liste relue sans la personne, focus sur Membres', async () => {
      const app = await openGroup(familleSeenBy(ANA));
      const { inside } = await app.askToRemove('Bob Martin');

      await userEvent.click(inside.getByRole('button', { name: 'Retirer' }));
      await app.respond(
        { request: isMemberRemoval(GROUP_ID, BOB.id), reply: notFound },
        { request: isGroupRead(GROUP_ID), reply: serveJson(familleSeenBy(ANA, [ANA, CLEO])) },
      );

      expect(app.router.url).toBe(GROUP_URL);
      expect(app.toasts()).toEqual(['Information : Cette personne ne fait plus partie du groupe.']);
      expect(app.rowTexts()).toEqual(
        [
          'Ana Lefèvre (vous) Propriétaire Membre depuis le 3 octobre 2026',
          'Cléo Durand Membre Membre depuis le 15 novembre 2026 Écrire à Cléo Durand Retirer',
        ].map(compact),
      );
      expect(document.activeElement).toBe(
        app.main().getByRole('heading', { level: 2, name: 'Membres (2 sur 30)' }),
      );
    });

    it.each([
      [
        '403 : la personne n’est plus propriétaire',
        groupProblem(403, 'GROUP_OWNER_ONLY'),
        'Avertissement : Action réservée au propriétaire du groupe.',
      ],
      [
        '409 : la cible est propriétaire',
        groupProblem(409, 'OWNER_NOT_REMOVABLE'),
        'Avertissement : La demande est en conflit avec l’état actuel. Rechargez la page.',
      ],
    ])('refus %s : toast, la page reste en l’état', async (_case, reply, toast) => {
      const app = await openGroup(familleSeenBy(ANA));
      const { inside } = await app.askToRemove('Bob Martin');

      await userEvent.click(inside.getByRole('button', { name: 'Retirer' }));
      await app.respond({ request: isMemberRemoval(GROUP_ID, BOB.id), reply });

      expect(app.router.url).toBe(GROUP_URL);
      expect(app.toasts()).toEqual([toast]);
      expect(app.rows()).toHaveLength(3);
    });
  });

  describe('modifier le groupe', () => {
    it('la propriétaire peut modifier, supprimer ou quitter le groupe', async () => {
      const { main } = await openGroup(familleSeenBy(ANA));

      expect(main().getByRole('button', { name: 'Modifier' })).toBeTruthy();
      expect(main().getByRole('button', { name: 'Supprimer le groupe' })).toBeTruthy();
      expect(main().getByRole('button', { name: 'Quitter le groupe' })).toBeTruthy();
    });

    it('ouvre Modifier le groupe en modale, pré-rempli, focus sur le nom, compteurs à jour', async () => {
      const app = await openGroup(familleSeenBy(ANA));

      const { dialog, inside, name, description } = await openEdition(app);

      expect(openedAsModal(dialog)).toBe(true);
      expect(document.activeElement).toBe(name());
      expect(valueOf(name())).toBe('Famille Martin');
      expect(valueOf(description())).toBe('Les recettes du dimanche');
      expect(inside.getByRole('textbox', { name: 'Nom', description: /14\/60/ })).toBe(name());
      expect(inside.getByRole('textbox', { name: 'Description', description: /24\/280/ })).toBe(
        description(),
      );
      expect(inside.getAllByRole('button').map(normalized)).toEqual(['Enregistrer', 'Annuler']);
    });

    it('enregistre le nom rogné et la description vidée : titre mis à jour, toast, focus rendu à Modifier', async () => {
      const app = await openGroup(familleSeenBy(ANA));
      const opener = app.main().getByRole('button', { name: 'Modifier' });
      const { name, description, submit } = await openEdition(app);

      await userEvent.clear(name());
      await userEvent.type(name(), '  Famille Martin-Durand  ');
      await userEvent.clear(description());
      await userEvent.click(submit());
      const update = await app.pending(isGroupUpdate(GROUP_ID));

      expect(update.request.body).toEqual({ name: 'Famille Martin-Durand', description: null });
      serveJson(
        aGroupDetail({ ...familleSeenBy(ANA), name: 'Famille Martin-Durand', description: null }),
      )(update);
      await app.settle();

      expect(app.view.queryAllByRole('dialog')).toEqual([]);
      expect(app.main().getAllByRole('heading', { level: 1 }).map(normalized)).toEqual([
        'Famille Martin-Durand',
      ]);
      expect(app.main().queryByText('Les recettes du dimanche')).toBeNull();
      expect(app.rows()).toHaveLength(3);
      expect(app.router.url).toBe(GROUP_URL);
      expect(app.toasts()).toEqual(['Succès : Groupe modifié.']);
      expect(document.activeElement).toBe(opener);
    });

    it.each([
      ['un nom vide', 'Nom', '', NAME_REQUIRED],
      ['une description de 281 caractères', 'Description', 'a'.repeat(281), DESCRIPTION_TOO_LONG],
    ])('refuse %s sans envoyer de requête', async (_case, field, typed, message) => {
      const app = await openGroup(familleSeenBy(ANA));
      const { dialog, inside, submit } = await openEdition(app);

      await userEvent.clear(inside.getByRole('textbox', { name: field }));
      if (typed !== '') await userEvent.paste(typed);
      await userEvent.click(submit());
      await app.settle();

      const invalid = inside.getByRole('textbox', { name: field });
      expect(invalid.getAttribute('aria-invalid')).toBe('true');
      expect(inside.getByRole('textbox', { name: field, description: new RegExp(message) })).toBe(
        invalid,
      );
      expect(document.activeElement).toBe(invalid);
      expect(updateRequests(app)).toEqual([]);
      expect(app.view.queryAllByRole('dialog')).toEqual([dialog]);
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
    ])(
      'annule la modification par %s sans requête, focus rendu à Modifier',
      async (_way, dismiss) => {
        const app = await openGroup(familleSeenBy(ANA));
        const opener = app.main().getByRole('button', { name: 'Modifier' });
        const { dialog, name } = await openEdition(app);
        await userEvent.type(name(), ' bis');

        await dismiss(dialog);
        await app.settle();

        expect(app.view.queryAllByRole('dialog')).toEqual([]);
        expect(updateRequests(app)).toEqual([]);
        expect(app.main().getAllByRole('heading', { level: 1 }).map(normalized)).toEqual([
          'Famille Martin',
        ]);
        expect(app.toasts()).toEqual([]);
        expect(document.activeElement).toBe(opener);
      },
    );

    it.each([
      [
        '403 : la personne n’est plus propriétaire',
        groupProblem(403, 'GROUP_OWNER_ONLY'),
        OWNER_ONLY,
      ],
      ['429 : trop de requêtes', tooManyRequests, TOO_MANY],
    ])('refus %s : dialogue fermé, toast, groupe inchangé', async (_case, reply, toast) => {
      const app = await openGroup(familleSeenBy(ANA));
      const { name, submit } = await openEdition(app);
      await userEvent.type(name(), ' bis');
      await userEvent.click(submit());

      await app.respond({ request: isGroupUpdate(GROUP_ID), reply });

      expect(app.view.queryAllByRole('dialog')).toEqual([]);
      expect(app.router.url).toBe(GROUP_URL);
      expect(app.main().getAllByRole('heading', { level: 1 }).map(normalized)).toEqual([
        'Famille Martin',
      ]);
      expect(app.toasts()).toEqual([toast]);
    });

    it('404 pendant la modification : toast et retour à Mes groupes', async () => {
      const app = await openGroup(familleSeenBy(ANA));
      const { name, submit } = await openEdition(app);
      await userEvent.type(name(), ' bis');
      await userEvent.click(submit());

      await app.respond(
        { request: isGroupUpdate(GROUP_ID), reply: notFound },
        groupsList([JEUDI_SUMMARY]),
      );

      expect(app.router.url).toBe('/groupes');
      expect(app.toasts()).toEqual([GONE]);
    });
  });

  describe('supprimer le groupe', () => {
    const askToDelete = (app: GroupApp) =>
      app.confirmation(app.main().getByRole('button', { name: 'Supprimer le groupe' }));

    it('supprime le groupe après confirmation : toast, retour à Mes groupes, focus sur le titre', async () => {
      const app = await openGroup(familleSeenBy(ANA));
      const { dialog, inside } = await askToDelete(app);

      expect(openedAsModal(dialog)).toBe(true);
      expect(
        app.view.getByRole('alertdialog', {
          name: 'Supprimer « Famille Martin » ?',
          description: 'Ses membres en perdront l’accès. Cette action est définitive.',
        }),
      ).toBe(dialog);

      await userEvent.click(inside.getByRole('button', { name: 'Supprimer' }));
      const deletion = await app.pending(isGroupDeletion(GROUP_ID));
      expect(deletion.request.body).toBeNull();
      noContent(deletion);
      await app.respond(groupsList([JEUDI_SUMMARY]));

      expect(app.confirmations()).toEqual([]);
      expect(app.router.url).toBe('/groupes');
      expect(app.toasts()).toEqual(['Succès : Groupe supprimé.']);
      expect(document.activeElement).toBe(
        app.main().getByRole('heading', { level: 1, name: 'Mes groupes' }),
      );
    });

    it('annuler la suppression ne supprime rien et rend le focus au bouton', async () => {
      const app = await openGroup(familleSeenBy(ANA));
      const { opener, dialog } = await askToDelete(app);

      await userEvent.click(within(dialog).getByRole('button', { name: 'Annuler' }));
      await app.settle();

      app.httpMock.expectNone(isGroupDeletion(GROUP_ID));
      expect(app.confirmations()).toEqual([]);
      expect(app.router.url).toBe(GROUP_URL);
      expect(app.toasts()).toEqual([]);
      expect(document.activeElement).toBe(opener);
    });

    it('404 pendant la suppression : toast et retour à Mes groupes', async () => {
      const app = await openGroup(familleSeenBy(ANA));
      const { inside } = await askToDelete(app);

      await userEvent.click(inside.getByRole('button', { name: 'Supprimer' }));
      await app.respond(
        { request: isGroupDeletion(GROUP_ID), reply: notFound },
        groupsList([JEUDI_SUMMARY]),
      );

      expect(app.router.url).toBe('/groupes');
      expect(app.toasts()).toEqual([GONE]);
    });

    it('403 pendant la suppression : toast, la page reste en l’état', async () => {
      const app = await openGroup(familleSeenBy(ANA));
      const { inside } = await askToDelete(app);

      await userEvent.click(inside.getByRole('button', { name: 'Supprimer' }));
      await app.respond({
        request: isGroupDeletion(GROUP_ID),
        reply: groupProblem(403, 'GROUP_OWNER_ONLY'),
      });

      expect(app.router.url).toBe(GROUP_URL);
      expect(app.toasts()).toEqual([OWNER_ONLY]);
      expect(app.rows()).toHaveLength(3);
    });

    it('n’envoie qu’une suppression quand on insiste pendant la requête', async () => {
      const app = await openGroup(familleSeenBy(ANA));
      const { opener, inside } = await askToDelete(app);
      await userEvent.click(inside.getByRole('button', { name: 'Supprimer' }));
      const deleting = await app.pending(isGroupDeletion(GROUP_ID));

      await userEvent.click(opener);
      TestBed.tick();

      expect(app.confirmations()).toEqual([]);
      expect(app.httpMock.match(isGroupDeletion(GROUP_ID))).toEqual([]);
      noContent(deleting);
      await app.respond(groupsList([JEUDI_SUMMARY]));
      expect(app.router.url).toBe('/groupes');
    });
  });

  describe('catalogue relu après un changement d’adhésion', () => {
    const openLogged = async (detail: GroupDetail, session: object) => {
      const log = recordRequests();
      const app = await openGroup(detail, session, [log.provider]);
      return { app, log };
    };

    it('relit le catalogue une fois le départ accepté', async () => {
      const { app, log } = await openLogged(familleSeenBy(BOB), BOB_SESSION);
      const { inside } = await app.askToLeave();

      await userEvent.click(inside.getByRole('button', { name: 'Quitter' }));
      await app.respond(
        { request: isGroupLeave(GROUP_ID), reply: groupLeft('left') },
        groupsList([JEUDI_SUMMARY]),
      );

      expect(app.router.url).toBe('/groupes');
      expect(catalogueReadsAfter(log.sent(), isGroupLeave(GROUP_ID))).toBe(1);
    });

    it('relit le catalogue une fois le membre retiré', async () => {
      const { app, log } = await openLogged(familleSeenBy(ANA), ANA_SESSION);
      const { inside } = await app.askToRemove('Bob Martin');

      await userEvent.click(inside.getByRole('button', { name: 'Retirer' }));
      await app.respond(
        { request: isMemberRemoval(GROUP_ID, BOB.id), reply: noContent },
        { request: isGroupRead(GROUP_ID), reply: serveJson(familleSeenBy(ANA, [ANA, CLEO])) },
      );

      expect(app.toasts()).toEqual(['Succès : Bob Martin a été retiré du groupe.']);
      expect(catalogueReadsAfter(log.sent(), isMemberRemoval(GROUP_ID, BOB.id))).toBe(1);
    });

    it('relit le catalogue une fois le groupe supprimé', async () => {
      const { app, log } = await openLogged(familleSeenBy(ANA), ANA_SESSION);
      const { inside } = await app.confirmation(
        app.main().getByRole('button', { name: 'Supprimer le groupe' }),
      );

      await userEvent.click(inside.getByRole('button', { name: 'Supprimer' }));
      await app.respond(
        { request: isGroupDeletion(GROUP_ID), reply: noContent },
        groupsList([JEUDI_SUMMARY]),
      );

      expect(app.router.url).toBe('/groupes');
      expect(catalogueReadsAfter(log.sent(), isGroupDeletion(GROUP_ID))).toBe(1);
    });

    it('ne relit pas le catalogue quand le départ est annulé', async () => {
      const { app, log } = await openLogged(familleSeenBy(BOB), BOB_SESSION);
      const before = log.sent().filter(isCatalogueRead).length;
      const { dialog } = await app.askToLeave();

      await userEvent.click(within(dialog).getByRole('button', { name: 'Annuler' }));
      await app.settle();

      expect(log.sent().filter(isCatalogueRead)).toHaveLength(before);
    });

    it('ne relit pas le catalogue quand le serveur refuse le retrait', async () => {
      const { app, log } = await openLogged(familleSeenBy(ANA), ANA_SESSION);
      const { inside } = await app.askToRemove('Bob Martin');

      await userEvent.click(inside.getByRole('button', { name: 'Retirer' }));
      await app.respond({
        request: isMemberRemoval(GROUP_ID, BOB.id),
        reply: groupProblem(403, 'GROUP_OWNER_ONLY'),
      });

      expect(catalogueReadsAfter(log.sent(), isMemberRemoval(GROUP_ID, BOB.id))).toBe(0);
    });
  });

  describe('accessibilité', () => {
    it.each([
      ['de la propriétaire', ANA, ANA_SESSION],
      ['d’un membre', BOB, BOB_SESSION],
    ] as const)('n’a aucune violation axe sur la page vue %s', async (_who, viewer, session) => {
      const { root, router } = await openGroup(familleSeenBy(viewer), session);

      const results = await axe.run(root, AXE_OPTIONS);

      expect(router.url).toBe(GROUP_URL);
      expect(
        results.violations.map(
          (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
        ),
      ).toEqual([]);
    });

    it('n’a aucune violation axe sur Groupe introuvable', async () => {
      const app = await openAccountApp(GROUP_URL, ANA_SESSION, [
        { request: isGroupRead(GROUP_ID), reply: notFound },
      ]);

      const results = await axe.run(app.root, AXE_OPTIONS);

      expect(
        app.main().getByRole('heading', { level: 1, name: 'Groupe introuvable' }),
      ).toBeTruthy();
      expect(results.violations.map((v) => v.id)).toEqual([]);
    });

    it('n’a aucune violation axe, confirmation de départ ouverte', async () => {
      const app = await openGroup(familleSeenBy(ANA));
      const { dialog } = await app.askToLeave();

      const results = await axe.run(app.root, AXE_OPTIONS);

      expect(openedAsModal(dialog)).toBe(true);
      expect(results.violations.map((v) => v.id)).toEqual([]);
    });

    it('n’a aucune violation axe, dialogue de modification ouvert', async () => {
      const app = await openGroup(familleSeenBy(ANA));
      const { dialog } = await openEdition(app);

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
