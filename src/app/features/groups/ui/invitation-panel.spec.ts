import { HttpBackend, type HttpRequest } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { refuse } from '../../auth/testing/auth-page.harness';
import { openedAsModal } from '../../../../testing/dialog-polyfill';
import {
  ANA,
  AXE_OPTIONS,
  GROUP_ID,
  GROUP_URL,
  familleSeenBy,
  normalized,
  notFound,
  openGroup,
} from '../testing/group-page.harness';
import {
  aGroupSummary,
  anIssuedInvitation,
  groupProblem,
  groupsList,
  isGroupRead,
  isInvitationIssue,
  isInvitationRevocation,
  noContent,
  serveJson,
} from '../testing/groups-http';

const TOKEN = anIssuedInvitation().token;
const SECOND_TOKEN = 'Zr7Pq2_Lw9Xc4Vb1Nm6Ks3Jd8Hf5Gt0Ya-Ue2Io7Ckx';
const ACTIVE_UNTIL_21 = 'Un lien est actif jusqu’au 21 novembre 2026.';
const ISSUED = 'Succès : Lien d’invitation créé.';
const SHOWN_ONCE = 'Ce lien ne sera plus affiché après avoir quitté la page.';
const COPY_FALLBACK =
  'Copie impossible : le lien est sélectionné, copiez-le avec Ctrl+C ou un appui long.';
const GONE = 'Avertissement : Ce groupe n’existe plus ou vous n’en faites plus partie.';
const DURATIONS = ['1 jour', '7 jours', '30 jours'] as const;

const linkFor = (token: string): string => `${window.location.origin}/invitation#${token}`;

const valueOf = (element: HTMLElement): string =>
  element instanceof HTMLInputElement ? element.value : '';

const JEUDI_SUMMARY = aGroupSummary({
  id: '0b7d3c1a-5e6f-4a7b-9c8d-1e2f3a4b5c6d',
  name: 'Amis du jeudi',
  role: 'member',
});

const openInvitations = async (invitation: { expiresAt: string } | null = null) => {
  const app = await openGroup(familleSeenBy(ANA, undefined, invitation));
  const panel = () => within(app.main().getByRole('region', { name: 'Inviter' }));
  const linkField = () => panel().getByRole('textbox', { name: 'Lien d’invitation' });
  const shownLink = () => panel().queryByRole('textbox', { name: 'Lien d’invitation' });
  const issueRequests = () => {
    TestBed.tick();
    return app.httpMock.match(isInvitationIssue(GROUP_ID));
  };
  const issue = async (served = anIssuedInvitation()) => {
    await userEvent.click(panel().getByRole('button', { name: 'Créer le lien' }));
    const req = await app.pending(isInvitationIssue(GROUP_ID));
    serveJson(served)(req);
    await app.settle();
    return req;
  };
  const copy = () => userEvent.click(panel().getByRole('button', { name: 'Copier le lien' }));
  const durations = () => {
    const group = within(panel().getByRole('group', { name: 'Durée du lien' }));
    return DURATIONS.map((name) => {
      const radio = group.getByRole('radio', { name });
      return [name, radio instanceof HTMLInputElement && radio.checked] as const;
    });
  };
  return { ...app, panel, linkField, shownLink, issueRequests, issue, copy, durations };
};

describe('GroupPage — inviter (/groupes/:id)', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  describe('sans lien actif', () => {
    it('propose à la propriétaire une durée de 7 jours par défaut et Créer le lien, sans lien affiché', async () => {
      const app = await openInvitations();

      expect(app.main().getByRole('heading', { level: 2, name: 'Inviter' })).toBeTruthy();
      expect(app.durations()).toEqual([
        ['1 jour', false],
        ['7 jours', true],
        ['30 jours', false],
      ]);
      expect(app.panel().getAllByRole('button').map(normalized)).toEqual(['Créer le lien']);
      expect(app.shownLink()).toBeNull();
    });

    it('crée un lien de 7 jours par défaut et l’affiche une seule fois, en lecture seule, avec sa date', async () => {
      const app = await openInvitations();

      const req = await app.issue();

      expect(req.request.body).toEqual({ durationDays: 7 });
      expect(valueOf(app.linkField())).toBe(linkFor(TOKEN));
      expect(app.linkField().hasAttribute('readonly')).toBe(true);
      expect(app.panel().getByText(SHOWN_ONCE)).toBeTruthy();
      expect(app.panel().getByText(ACTIVE_UNTIL_21)).toBeTruthy();
      expect(app.panel().getByRole('button', { name: 'Copier le lien' })).toBeTruthy();
      expect(app.panel().getByRole('button', { name: 'Révoquer le lien' })).toBeTruthy();
      expect(app.toasts()).toEqual([ISSUED]);
      expect(app.router.url).toBe(GROUP_URL);
    });

    it.each([
      ['1 jour', 1],
      ['30 jours', 30],
    ] as const)('crée un lien pour la durée choisie : %s', async (label, durationDays) => {
      const app = await openInvitations();
      await userEvent.click(app.panel().getByRole('radio', { name: label }));

      const req = await app.issue();

      expect(req.request.body).toEqual({ durationDays });
    });

    it('n’envoie qu’une création quand on insiste pendant la requête', async () => {
      const app = await openInvitations();
      const create = app.panel().getByRole('button', { name: 'Créer le lien' });
      await userEvent.click(create);
      const issuing = await app.pending(isInvitationIssue(GROUP_ID));

      await userEvent.click(create);

      expect(app.issueRequests()).toEqual([]);
      serveJson(anIssuedInvitation())(issuing);
      await app.settle();
      expect(valueOf(app.linkField())).toBe(linkFor(TOKEN));
    });

    it.each([
      [
        '403 : la personne n’est plus propriétaire',
        groupProblem(403, 'GROUP_OWNER_ONLY'),
        'Avertissement : Action réservée au propriétaire du groupe.',
      ],
      [
        '429 : trop de requêtes',
        refuse(429, { type: 'about:blank', title: 'Trop de requêtes', status: 429 }),
        'Avertissement : Trop de requêtes. Réessayez dans quelques instants.',
      ],
    ])(
      'refus %s : toast, aucun lien affiché, la création reste possible',
      async (_case, reply, toast) => {
        const app = await openInvitations();

        await userEvent.click(app.panel().getByRole('button', { name: 'Créer le lien' }));
        await app.respond({ request: isInvitationIssue(GROUP_ID), reply });

        expect(app.router.url).toBe(GROUP_URL);
        expect(app.toasts()).toEqual([toast]);
        expect(app.shownLink()).toBeNull();
        expect(app.panel().getAllByRole('button').map(normalized)).toEqual(['Créer le lien']);
      },
    );

    it('404 pendant la création du lien : toast et retour à Mes groupes', async () => {
      const app = await openInvitations();

      await userEvent.click(app.panel().getByRole('button', { name: 'Créer le lien' }));
      await app.respond(
        { request: isInvitationIssue(GROUP_ID), reply: notFound },
        groupsList([JEUDI_SUMMARY]),
      );

      expect(app.router.url).toBe('/groupes');
      expect(app.toasts()).toEqual([GONE]);
    });
  });

  describe('le jeton reste secret', () => {
    it('le jeton n’apparaît ni dans l’adresse de la page ni dans aucune requête envoyée', async () => {
      const app = await openInvitations();
      const handle = vi.spyOn(TestBed.inject(HttpBackend), 'handle');
      const sent = (): HttpRequest<unknown>[] => handle.mock.calls.map(([req]) => req);
      const issuedThenRevoked: unknown = expect.arrayContaining([
        `PUT /api/groups/${GROUP_ID}/invitation`,
        `DELETE /api/groups/${GROUP_ID}/invitation`,
      ]);

      await app.issue();
      const { inside } = await app.confirmation(
        app.panel().getByRole('button', { name: 'Révoquer le lien' }),
      );
      await userEvent.click(inside.getByRole('button', { name: 'Révoquer' }));
      await app.respond({ request: isInvitationRevocation(GROUP_ID), reply: noContent });

      expect(sent().map((req) => `${req.method} ${req.urlWithParams}`)).toEqual(issuedThenRevoked);
      expect(
        sent()
          .map((req) => `${req.urlWithParams} ${JSON.stringify(req.body)}`)
          .filter((text) => text.includes(TOKEN)),
      ).toEqual([]);
      expect(app.router.url).toBe(GROUP_URL);
      expect(window.location.href).not.toContain(TOKEN);
      expect(JSON.stringify(window.history.state)).not.toContain(TOKEN);
    });

    it('ne montre plus le lien après avoir quitté la page : seule sa date d’expiration reste', async () => {
      const app = await openInvitations();
      const issued = anIssuedInvitation();
      await app.issue(issued);

      await app.router.navigateByUrl('/groupes');
      await app.respond(groupsList([JEUDI_SUMMARY]));
      void app.router.navigateByUrl(GROUP_URL);
      await app.respond({
        request: isGroupRead(GROUP_ID),
        reply: serveJson(familleSeenBy(ANA, undefined, { expiresAt: issued.expiresAt })),
      });

      expect(app.router.url).toBe(GROUP_URL);
      expect(app.panel().getByText(ACTIVE_UNTIL_21)).toBeTruthy();
      expect(app.shownLink()).toBeNull();
      expect(app.root.textContent).not.toContain(TOKEN);
      expect(
        Array.from(app.root.querySelectorAll('input'), (input) => input.value).filter((value) =>
          value.includes(TOKEN),
        ),
      ).toEqual([]);
    });
  });

  describe('copier le lien', () => {
    it('copie le lien dans le presse-papiers : toast Lien copié', async () => {
      const app = await openInvitations();
      await app.issue();
      const user = userEvent.setup();

      await user.click(app.panel().getByRole('button', { name: 'Copier le lien' }));

      await vi.waitFor(() => {
        TestBed.tick();
        expect(app.toasts()).toEqual([ISSUED, 'Succès : Lien copié.']);
      });
      await expect(navigator.clipboard.readText()).resolves.toBe(linkFor(TOKEN));
      expect(app.panel().queryByText(COPY_FALLBACK)).toBeNull();
    });

    it.each([
      [
        'sans presse-papiers',
        () => {
          Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
        },
      ],
      [
        'quand le presse-papiers refuse l’écriture',
        () => {
          userEvent.setup();
          vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(
            new DOMException('Écriture refusée', 'NotAllowedError'),
          );
        },
      ],
    ])(
      '%s : sélectionne le lien, le focalise et explique comment le copier',
      async (_case, clipboard) => {
        const app = await openInvitations();
        await app.issue();
        clipboard();

        await app.copy();

        const field = app.linkField();
        await vi.waitFor(() => {
          TestBed.tick();
          expect(document.activeElement).toBe(field);
        });
        const input = field instanceof HTMLInputElement ? field : null;
        expect([input?.selectionStart, input?.selectionEnd]).toEqual([0, linkFor(TOKEN).length]);
        expect(
          app.panel().getByRole('textbox', {
            name: 'Lien d’invitation',
            description: COPY_FALLBACK,
          }),
        ).toBe(field);
        expect(app.toasts()).toEqual([ISSUED]);
      },
    );

    it('une copie réussie après un échec efface le message de repli', async () => {
      const app = await openInvitations();
      await app.issue();
      const user = userEvent.setup();
      vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(
        new DOMException('Écriture refusée', 'NotAllowedError'),
      );
      await user.click(app.panel().getByRole('button', { name: 'Copier le lien' }));
      await vi.waitFor(() => {
        TestBed.tick();
        expect(app.panel().getByText(COPY_FALLBACK)).toBeTruthy();
      });

      await user.click(app.panel().getByRole('button', { name: 'Copier le lien' }));

      await vi.waitFor(() => {
        TestBed.tick();
        expect(app.toasts()).toEqual([ISSUED, 'Succès : Lien copié.']);
      });
      expect(app.panel().queryByText(COPY_FALLBACK)).toBeNull();
      expect(app.linkField().getAttribute('aria-describedby')).toBeNull();
      await expect(navigator.clipboard.readText()).resolves.toBe(linkFor(TOKEN));
    });
  });

  describe('lien actif', () => {
    it('montre la date d’expiration du lien actif à l’heure de Paris, sans le lien', async () => {
      const app = await openInvitations({ expiresAt: '2026-11-21T23:30:00.000Z' });

      expect(app.panel().getByText('Un lien est actif jusqu’au 22 novembre 2026.')).toBeTruthy();
      expect(app.shownLink()).toBeNull();
      expect(app.panel().getAllByRole('button').map(normalized)).toEqual([
        'Créer un nouveau lien',
        'Révoquer le lien',
      ]);
    });

    it('révoque le lien après confirmation : toast, plus de lien actif, focus sur Inviter', async () => {
      const app = await openInvitations({ expiresAt: '2026-11-21T10:16:22.896Z' });
      const { dialog, inside } = await app.confirmation(
        app.panel().getByRole('button', { name: 'Révoquer le lien' }),
      );

      expect(openedAsModal(dialog)).toBe(true);
      expect(
        app.view.getByRole('alertdialog', {
          name: 'Révoquer le lien d’invitation ?',
          description: 'Le lien actuel cessera de fonctionner.',
        }),
      ).toBe(dialog);

      await userEvent.click(inside.getByRole('button', { name: 'Révoquer' }));
      const revocation = await app.pending(isInvitationRevocation(GROUP_ID));
      expect(revocation.request.body).toBeNull();
      noContent(revocation);
      await app.settle();

      expect(app.confirmations()).toEqual([]);
      expect(app.panel().queryByText(ACTIVE_UNTIL_21)).toBeNull();
      expect(app.panel().getAllByRole('button').map(normalized)).toEqual(['Créer le lien']);
      expect(app.toasts()).toEqual(['Succès : Lien révoqué.']);
      expect(document.activeElement).toBe(
        app.main().getByRole('heading', { level: 2, name: 'Inviter' }),
      );
    });

    it('annuler la révocation garde le lien et rend le focus au bouton', async () => {
      const app = await openInvitations({ expiresAt: '2026-11-21T10:16:22.896Z' });
      const { opener, dialog } = await app.confirmation(
        app.panel().getByRole('button', { name: 'Révoquer le lien' }),
      );

      await userEvent.click(within(dialog).getByRole('button', { name: 'Annuler' }));
      await app.settle();

      app.httpMock.expectNone(isInvitationRevocation(GROUP_ID));
      expect(app.confirmations()).toEqual([]);
      expect(app.panel().getByText(ACTIVE_UNTIL_21)).toBeTruthy();
      expect(app.toasts()).toEqual([]);
      expect(document.activeElement).toBe(opener);
    });

    it('révoquer un lien tout juste créé efface le lien affiché', async () => {
      const app = await openInvitations();
      await app.issue();
      const { inside } = await app.confirmation(
        app.panel().getByRole('button', { name: 'Révoquer le lien' }),
      );

      await userEvent.click(inside.getByRole('button', { name: 'Révoquer' }));
      await app.respond({ request: isInvitationRevocation(GROUP_ID), reply: noContent });

      expect(app.shownLink()).toBeNull();
      expect(app.panel().queryByText(SHOWN_ONCE)).toBeNull();
      expect(app.toasts()).toEqual([ISSUED, 'Succès : Lien révoqué.']);
    });

    it('404 pendant la révocation : toast et retour à Mes groupes', async () => {
      const app = await openInvitations({ expiresAt: '2026-11-21T10:16:22.896Z' });
      const { inside } = await app.confirmation(
        app.panel().getByRole('button', { name: 'Révoquer le lien' }),
      );

      await userEvent.click(inside.getByRole('button', { name: 'Révoquer' }));
      await app.respond(
        { request: isInvitationRevocation(GROUP_ID), reply: notFound },
        groupsList([JEUDI_SUMMARY]),
      );

      expect(app.router.url).toBe('/groupes');
      expect(app.toasts()).toEqual([GONE]);
    });

    it('créer un nouveau lien demande confirmation, puis affiche le nouveau lien à la durée choisie', async () => {
      const app = await openInvitations({ expiresAt: '2026-11-21T10:16:22.896Z' });
      await userEvent.click(app.panel().getByRole('radio', { name: '30 jours' }));
      const { dialog, inside } = await app.confirmation(
        app.panel().getByRole('button', { name: 'Créer un nouveau lien' }),
      );

      expect(openedAsModal(dialog)).toBe(true);
      expect(
        app.view.getByRole('alertdialog', {
          name: 'Remplacer le lien d’invitation ?',
          description: 'Le lien actuel cessera de fonctionner.',
        }),
      ).toBe(dialog);

      await userEvent.click(inside.getByRole('button', { name: 'Remplacer le lien' }));
      const req = await app.pending(isInvitationIssue(GROUP_ID));
      serveJson(anIssuedInvitation({ token: SECOND_TOKEN, expiresAt: '2026-12-14T10:00:00.000Z' }))(
        req,
      );
      await app.settle();

      expect(req.request.body).toEqual({ durationDays: 30 });
      expect(app.confirmations()).toEqual([]);
      expect(valueOf(app.linkField())).toBe(linkFor(SECOND_TOKEN));
      expect(app.panel().getByText('Un lien est actif jusqu’au 14 décembre 2026.')).toBeTruthy();
      expect(app.toasts()).toEqual([ISSUED]);
    });

    it('annuler le remplacement n’envoie rien et rend le focus au bouton', async () => {
      const app = await openInvitations({ expiresAt: '2026-11-21T10:16:22.896Z' });
      const { opener, dialog } = await app.confirmation(
        app.panel().getByRole('button', { name: 'Créer un nouveau lien' }),
      );

      await userEvent.keyboard('{Escape}');
      await app.settle();

      expect(app.issueRequests()).toEqual([]);
      expect(app.confirmations()).toEqual([]);
      expect(dialog.isConnected).toBe(false);
      expect(app.shownLink()).toBeNull();
      expect(document.activeElement).toBe(opener);
    });
  });

  describe('accessibilité', () => {
    it.each([
      ['lien tout juste créé', null, true],
      ['lien actif', { expiresAt: '2026-11-21T10:16:22.896Z' }, false],
    ] as const)(
      'n’a aucune violation axe avec le panneau d’invitation, %s',
      async (_state, invitation, issue) => {
        const app = await openInvitations(invitation);
        if (issue) await app.issue();

        const results = await axe.run(app.root, AXE_OPTIONS);

        expect(app.main().getByRole('heading', { level: 2, name: 'Inviter' })).toBeTruthy();
        expect(
          results.violations.map(
            (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
          ),
        ).toEqual([]);
      },
    );
  });
});
