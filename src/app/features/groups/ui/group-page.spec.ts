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
  type GroupMemberBody,
  aGroupDetail,
  aGroupMember,
  aGroupSummary,
  groupLeft,
  groupProblem,
  groupsList,
  isGroupLeave,
  isGroupRead,
  isMemberRemoval,
  noContent,
  serveJson,
} from '../testing/groups-http';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;

const GROUP_ID = '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d';
const GROUP_URL = `/groupes/${GROUP_ID}`;

const ANA = {
  id: 'user-ana',
  name: 'Ana Lefèvre',
  role: 'owner',
  joinedAt: '2026-10-03T08:00:00.000Z',
} as const;
const BOB = {
  id: 'user-bob',
  name: 'Bob Martin',
  role: 'member',
  joinedAt: '2026-11-01T10:00:00.000Z',
} as const;
const CLEO = {
  id: 'user-cleo',
  name: 'Cléo Durand',
  role: 'member',
  joinedAt: '2026-11-14T23:30:00.000Z',
} as const;
type Person = typeof ANA | typeof BOB | typeof CLEO;

const ANA_SESSION = aSessionBody({ id: ANA.id, name: ANA.name });
const BOB_SESSION = aSessionBody({ id: BOB.id, name: BOB.name });

const familleSeenBy = (viewer: Person, people: readonly Person[] = [ANA, BOB, CLEO]) =>
  aGroupDetail({
    viewerRole: viewer.role,
    id: GROUP_ID,
    name: 'Famille Martin',
    description: 'Les recettes du dimanche',
    members: people.map((person): GroupMemberBody =>
      aGroupMember({ ...person, isViewer: person.id === viewer.id }),
    ),
  });

const JEUDI_SUMMARY = aGroupSummary({
  id: '0b7d3c1a-5e6f-4a7b-9c8d-1e2f3a4b5c6d',
  name: 'Amis du jeudi',
  role: 'member',
});

const GONE = 'Avertissement : Ce groupe n’existe plus ou vous n’en faites plus partie.';
const READ_FAILURE = 'Ce groupe n’a pas pu être chargé.';
const notFound = refuse(404, { type: 'about:blank', title: 'Ressource introuvable', status: 404 });

const normalized = (element: Element): string => element.textContent.replace(/\s+/g, ' ').trim();
const compact = (text: string): string => text.replace(/\s+/g, '');

const openGroup = async (detail: GroupDetail, session: object = ANA_SESSION) => {
  const app = await openAccountApp(GROUP_URL, session, [
    { request: isGroupRead(GROUP_ID), reply: serveJson(detail) },
  ]);
  const rows = () => within(app.main().getByRole('list')).getAllByRole('listitem');
  const rowTexts = () => rows().map((row) => compact(row.textContent));
  const toasts = (): string[] => {
    const list = toastStackOf(app.root).queryByRole('list', { name: 'Notifications' });
    return list === null ? [] : within(list).getAllByRole('listitem').map(normalized);
  };
  const confirmations = () => app.view.queryAllByRole('alertdialog');
  const leaveButton = () => app.main().getByRole('button', { name: 'Quitter le groupe' });
  const removeButton = (name: string) =>
    app.main().getByRole('button', { name: 'Retirer', description: name });
  const confirmation = async (opener: HTMLElement) => {
    await userEvent.click(opener);
    await app.settle();
    const dialog = asDialog(app.view.getByRole('alertdialog'));
    return { opener, dialog, inside: within(dialog) };
  };
  const askToLeave = () => confirmation(leaveButton());
  const askToRemove = (name: string) => confirmation(removeButton(name));
  return {
    ...app,
    rows,
    rowTexts,
    toasts,
    confirmations,
    leaveButton,
    removeButton,
    askToLeave,
    askToRemove,
  };
};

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
          'Ana Lefèvre Propriétaire Membre depuis le 3 octobre 2026',
          'Bob Martin (vous) Membre Membre depuis le 1 novembre 2026',
          'Cléo Durand Membre Membre depuis le 15 novembre 2026',
        ].map(compact),
      );
    });

    it('propose à la propriétaire de retirer chaque membre, nommé, sauf elle-même', async () => {
      const { main, rowTexts, removeButton } = await openGroup(familleSeenBy(ANA));

      expect(rowTexts()).toEqual(
        [
          'Ana Lefèvre (vous) Propriétaire Membre depuis le 3 octobre 2026',
          'Bob Martin Membre Membre depuis le 1 novembre 2026 Retirer',
          'Cléo Durand Membre Membre depuis le 15 novembre 2026 Retirer',
        ].map(compact),
      );
      expect(main().getAllByRole('button', { name: 'Retirer' })).toEqual([
        removeButton('Bob Martin'),
        removeButton('Cléo Durand'),
      ]);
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
          'Cléo Durand Membre Membre depuis le 15 novembre 2026 Retirer',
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
          'Cléo Durand Membre Membre depuis le 15 novembre 2026 Retirer',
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
  });
});
