import { Location, PlatformNavigation } from '@angular/common';
import type { HttpRequest } from '@angular/common/http';
import type { EnvironmentProviders, Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { toastStackOf } from '../../../core/notifications/testing/toast-stack';
import { Clock } from '../../../core/time/clock';
import {
  type ExpectedRequest,
  openAccountApp,
  startAccountApp,
} from '../../account/testing/account-app.harness';
import { type Reply, networkFailure, tooManyAttempts } from '../../auth/testing/auth-page.harness';
import {
  AXE_OPTIONS,
  BOB,
  BOB_SESSION,
  GROUP_ID,
  GROUP_URL,
  familleSeenBy,
  catalogueReadsAfter,
  normalized,
  recordRequests,
} from '../testing/group-page.harness';
import {
  type InvitationPreviewBody,
  aGroupSummary,
  aJoinedGroup,
  aMembershipPreview,
  anInvitationPreview,
  anIssuedInvitation,
  groupProblem,
  groupsList,
  isGroupRead,
  isInvitationAccept,
  isInvitationPreview,
  serveJson,
} from '../testing/groups-http';

const NOW = Date.parse('2026-11-14T10:00:00.000Z');
const ONE_HOUR = 3_600_000;
const PENDING_KEY = 'recetteflix_pending_invitation_v1';
const TOKEN = anIssuedInvitation().token;
const OTHER_TOKEN = 'Zr7Pq2_Lw9Xc4Vb1Nm6Ks3Jd8Hf5Gt0Ya-Ue2Io7Ckx';
const LINK = `/invitation#${TOKEN}`;

const READING = 'Lecture de l’invitation…';
const NONE =
  'Aucune invitation en attente : ouvrez le lien d’invitation reçu pour rejoindre un groupe.';
const INVALID = 'Ce lien d’invitation n’est plus valide. Demandez-en un nouveau.';
const JOINED = 'Succès : Vous avez rejoint « Famille Martin ».';
const ASK = 'Rejoindre « Famille Martin » ?';

const invalidLink = groupProblem(
  404,
  'INVITATION_INVALID',
  'Ce lien d’invitation n’est plus valide',
);
const fixedClock: Provider = { provide: Clock, useValue: { now: () => NOW } };

const storePending = (token: string, savedAt: number): void => {
  localStorage.setItem(PENDING_KEY, JSON.stringify({ token, savedAt }));
};

const pendingEntry = (): unknown => {
  const raw = localStorage.getItem(PENDING_KEY);
  if (raw === null) return null;
  const parsed: unknown = JSON.parse(raw);
  return parsed;
};

const capture = (reply: Reply) => {
  const bodies: unknown[] = [];
  const recording: Reply = (req) => {
    bodies.push(req.request.body);
    reply(req);
  };
  return { bodies, reply: recording };
};

const previewOf = (
  preview: InvitationPreviewBody = anInvitationPreview(),
): ExpectedRequest & { readonly bodies: unknown[] } => {
  const { bodies, reply } = capture(serveJson(preview));
  return { request: isInvitationPreview, reply, bodies };
};

// Sous TestBed, le routeur écrit dans la navigation de plate-forme simulée, jamais dans window.history.
const addressBar = () => {
  const location = TestBed.inject(Location);
  return {
    path: location.path(true),
    state: JSON.stringify(location.getState()),
    entries: TestBed.inject(PlatformNavigation)
      .entries()
      .map((entry) => `${entry.url ?? ''} ${JSON.stringify(entry.getState())}`),
  };
};

const lastEntryPath = (entries: readonly string[]): string => {
  const url = new URL((entries.at(-1) ?? '').split(' ')[0] ?? '');
  return url.pathname + url.hash;
};

const withInvitationPage = <T extends Awaited<ReturnType<typeof startAccountApp>>>(app: T) => {
  const buttons = () => app.main().queryAllByRole('button').map(normalized);
  const joinButton = () => app.main().getByRole('button', { name: 'Rejoindre le groupe' });
  const join = () => userEvent.click(joinButton());
  const toasts = (): string[] => {
    const list = toastStackOf(app.root).queryByRole('list', { name: 'Notifications' });
    return list === null ? [] : within(list).getAllByRole('listitem').map(normalized);
  };
  const requestsTo = (matcher: (req: HttpRequest<unknown>) => boolean) => {
    TestBed.tick();
    return app.httpMock.match(matcher);
  };
  return { ...app, buttons, joinButton, join, toasts, requestsTo };
};

const openInvitation = async (
  url: string,
  session: object | null,
  onArrival: readonly ExpectedRequest[] = [],
  providers: readonly (Provider | EnvironmentProviders)[] = [],
) => withInvitationPage(await openAccountApp(url, session, onArrival, [fixedClock, ...providers]));

const groupPageOf = (detail = familleSeenBy(BOB)): ExpectedRequest => ({
  request: isGroupRead(GROUP_ID),
  reply: serveJson(detail),
});

describe('InvitationPage (/invitation)', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  describe('arrivée par le lien', () => {
    it('retire le jeton de l’adresse dès l’arrivée, sans laisser d’entrée d’historique qui le porte', async () => {
      const { router } = await openInvitation(LINK, BOB_SESSION, [previewOf()]);
      const { path, state, entries } = addressBar();

      expect(router.url).toBe('/invitation');
      expect(path).toBe('/invitation');
      expect(state).not.toContain(TOKEN);
      expect(lastEntryPath(entries)).toBe('/invitation');
      expect(entries.filter((entry) => entry.includes(TOKEN))).toEqual([]);
    });

    it('un nouveau lien ouvert sur la page d’invitation déjà affichée montre son propre aperçu', async () => {
      const app = await openInvitation(`/invitation#${OTHER_TOKEN}`, BOB_SESSION, [
        previewOf(anInvitationPreview({ groupName: 'Amis du jeudi' })),
      ]);
      const preview = previewOf();

      await app.router.navigateByUrl(LINK);
      await app.respond(preview);

      expect(preview.bodies).toEqual([{ token: TOKEN }]);
      expect(app.main().getAllByRole('heading', { level: 2 }).map(normalized)).toEqual([ASK]);
      expect(addressBar().path).toBe('/invitation');
      expect(pendingEntry()).toEqual({ token: TOKEN, savedAt: NOW });
    });

    it('garde le jeton du lien une heure au plus, à l’heure de l’arrivée', async () => {
      await openInvitation(LINK, BOB_SESSION, [previewOf()]);

      expect(pendingEntry()).toEqual({ token: TOKEN, savedAt: NOW });
    });

    it('annonce la lecture de l’invitation sous un seul titre Invitation', async () => {
      const app = withInvitationPage(await startAccountApp(LINK, BOB_SESSION, [fixedClock]));

      const req = await app.pending(isInvitationPreview);
      TestBed.tick();
      const reading = normalized(app.main().getByRole('status'));
      serveJson(anInvitationPreview())(req);
      await app.settle();

      expect(reading).toBe(READING);
      expect(app.main().getAllByRole('heading', { level: 1 }).map(normalized)).toEqual([
        'Invitation',
      ]);
    });

    it('un nouveau lien remplace le jeton gardé', async () => {
      storePending(OTHER_TOKEN, NOW - 5 * 60_000);
      const preview = previewOf();

      await openInvitation(LINK, BOB_SESSION, [preview]);

      expect(preview.bodies).toEqual([{ token: TOKEN }]);
      expect(pendingEntry()).toEqual({ token: TOKEN, savedAt: NOW });
    });

    it('ignore un fragment mal formé : adresse nettoyée, rien de gardé, aucune invitation en attente', async () => {
      const app = await openInvitation('/invitation#pas-un-jeton', BOB_SESSION);

      expect(app.router.url).toBe('/invitation');
      expect(app.main().getByText(NONE)).toBeTruthy();
      expect(pendingEntry()).toBeNull();
      expect(app.requestsTo(isInvitationPreview)).toEqual([]);
    });
  });

  describe('visiteur', () => {
    it('envoie le visiteur à la connexion avec returnUrl=/invitation, sans jeton, en gardant le jeton', async () => {
      const app = await openInvitation(LINK, null);

      expect(app.router.url).toBe('/connexion?returnUrl=%2Finvitation');
      expect(addressBar().path).toBe('/connexion?returnUrl=%2Finvitation');
      expect(pendingEntry()).toEqual({ token: TOKEN, savedAt: NOW });
      expect(app.requestsTo(isInvitationPreview)).toEqual([]);
    });

    it('au retour de connexion, reprend le jeton gardé et montre l’aperçu', async () => {
      const app = await openInvitation(LINK, null);
      const preview = previewOf();

      await app.signInAs(BOB_SESSION, [preview]);

      expect(app.router.url).toBe('/invitation');
      expect(preview.bodies).toEqual([{ token: TOKEN }]);
      expect(app.main().getByRole('heading', { level: 2, name: ASK })).toBeTruthy();
    });

    it('retrouve le jeton gardé quand la connexion revient dans un autre onglet', async () => {
      storePending(TOKEN, NOW - ONE_HOUR + 1);
      const preview = previewOf();

      const app = await openInvitation('/invitation', BOB_SESSION, [preview]);

      expect(preview.bodies).toEqual([{ token: TOKEN }]);
      expect(app.main().getByRole('heading', { level: 2, name: ASK })).toBeTruthy();
    });

    it('oublie un jeton gardé depuis une heure : aucune invitation en attente', async () => {
      storePending(TOKEN, NOW - ONE_HOUR);

      const app = await openInvitation('/invitation', BOB_SESSION);

      expect(app.main().getByText(NONE)).toBeTruthy();
      expect(app.requestsTo(isInvitationPreview)).toEqual([]);
      expect(pendingEntry()).toBeNull();
    });

    it('sans jeton, explique au visiteur qu’aucune invitation n’est en attente, sans l’envoyer se connecter', async () => {
      const app = await openInvitation('/invitation', null);

      expect(app.router.url).toBe('/invitation');
      expect(app.main().getByText(NONE)).toBeTruthy();
      expect(app.buttons()).toEqual([]);
    });

    it('stockage indisponible : le jeton du lien suffit à une personne connectée pour rejoindre', async () => {
      for (const method of ['getItem', 'setItem', 'removeItem'] as const) {
        vi.spyOn(Storage.prototype, method).mockImplementation(() => {
          throw new DOMException('Accès refusé', 'SecurityError');
        });
      }
      const preview = previewOf();
      const app = await openInvitation(LINK, BOB_SESSION, [preview]);

      await app.join();
      const accept = capture(serveJson(aJoinedGroup()));
      await app.respond({ request: isInvitationAccept, reply: accept.reply }, groupPageOf());

      expect(preview.bodies).toEqual([{ token: TOKEN }]);
      expect(accept.bodies).toEqual([{ token: TOKEN }]);
      expect(app.router.url).toBe(GROUP_URL);
      expect(app.toasts()).toEqual([JOINED]);
    });
  });

  describe('aperçu et adhésion', () => {
    it.each([
      [1, '1 membre'],
      [3, '3 membres'],
    ])(
      'montre le nom du groupe et ses %i membres, avec Rejoindre le groupe et Plus tard',
      async (memberCount, label) => {
        const app = await openInvitation(LINK, BOB_SESSION, [
          previewOf(anInvitationPreview({ memberCount })),
        ]);

        expect(app.main().getByRole('heading', { level: 2, name: ASK })).toBeTruthy();
        expect(app.main().getByText(label)).toBeTruthy();
        expect(app.buttons()).toEqual(['Rejoindre le groupe', 'Plus tard']);
        expect(app.requestsTo(isInvitationAccept)).toEqual([]);
      },
    );

    it('rejoint le groupe : jeton dans le corps, toast, page du groupe, jeton oublié', async () => {
      const app = await openInvitation(LINK, BOB_SESSION, [previewOf()]);

      await app.join();
      const req = await app.pending(isInvitationAccept);
      const sent = [req.request.urlWithParams, req.request.body];
      serveJson(aJoinedGroup())(req);
      await app.respond(groupPageOf());

      expect(sent).toEqual(['/api/invitations/accept', { token: TOKEN }]);
      expect(app.router.url).toBe(GROUP_URL);
      expect(app.toasts()).toEqual([JOINED]);
      expect(app.main().getByRole('heading', { level: 1, name: 'Famille Martin' })).toBeTruthy();
      expect(pendingEntry()).toBeNull();
    });

    it('relit le catalogue une fois l’adhésion acceptée : les recettes du groupe y entrent', async () => {
      const log = recordRequests();
      const app = await openInvitation(LINK, BOB_SESSION, [previewOf()], [log.provider]);

      await app.join();
      await app.respond(
        { request: isInvitationAccept, reply: serveJson(aJoinedGroup()) },
        groupPageOf(),
      );

      expect(app.router.url).toBe(GROUP_URL);
      expect(catalogueReadsAfter(log.sent(), isInvitationAccept)).toBe(1);
    });

    it('ne relit pas le catalogue quand l’adhésion est refusée', async () => {
      const log = recordRequests();
      const app = await openInvitation(LINK, BOB_SESSION, [previewOf()], [log.provider]);

      await app.join();
      await app.respond({ request: isInvitationAccept, reply: invalidLink });

      expect(catalogueReadsAfter(log.sent(), isInvitationAccept)).toBe(0);
    });

    it('n’envoie qu’une adhésion quand on insiste pendant la requête, bouton signalé occupé', async () => {
      const app = await openInvitation(LINK, BOB_SESSION, [previewOf()]);

      await app.join();
      const req = await app.pending(isInvitationAccept);
      TestBed.tick();
      const busy = app.joinButton().getAttribute('aria-busy');
      await userEvent.click(app.joinButton());
      const extra = app.requestsTo(isInvitationAccept);
      serveJson(aJoinedGroup())(req);
      await app.respond(groupPageOf());

      expect(busy).toBe('true');
      expect(extra).toEqual([]);
      expect(app.router.url).toBe(GROUP_URL);
    });

    it('déjà membre : annonce Vous faites déjà partie de « X » avec un lien vers le groupe, sans adhésion', async () => {
      const app = await openInvitation(LINK, BOB_SESSION, [previewOf(aMembershipPreview())]);
      const link = app.main().getByRole('link', { name: 'Voir le groupe' });

      const shown = [
        app.main().getByText('Vous faites déjà partie de « Famille Martin ».') instanceof Element,
        link.getAttribute('href'),
        app.buttons(),
        pendingEntry(),
      ];
      await userEvent.click(link);
      await app.respond(groupPageOf());

      expect(shown).toEqual([true, GROUP_URL, [], null]);
      expect(app.requestsTo(isInvitationAccept)).toEqual([]);
      expect(app.router.url).toBe(GROUP_URL);
    });

    it('Plus tard oublie le jeton et mène à Mes groupes, sans adhésion', async () => {
      const app = await openInvitation(LINK, BOB_SESSION, [previewOf()]);

      await userEvent.click(app.main().getByRole('button', { name: 'Plus tard' }));
      await app.respond(groupsList([aGroupSummary({ role: 'member' })]));

      expect(app.router.url).toBe('/groupes');
      expect(app.main().getByRole('heading', { level: 1, name: 'Mes groupes' })).toBeTruthy();
      expect(pendingEntry()).toBeNull();
      expect(app.requestsTo(isInvitationAccept)).toEqual([]);
    });
  });

  describe('refus', () => {
    it('lien invalide à l’aperçu : message sur la page, aucune action, jeton oublié', async () => {
      const app = await openInvitation(LINK, BOB_SESSION, [
        { request: isInvitationPreview, reply: invalidLink },
      ]);

      expect(app.main().getByText(INVALID)).toBeTruthy();
      expect(app.main().getAllByRole('heading', { level: 1 }).map(normalized)).toEqual([
        'Invitation',
      ]);
      expect(app.buttons()).toEqual([]);
      expect(app.toasts()).toEqual([]);
      expect(pendingEntry()).toBeNull();
    });

    it('lien révoqué entre l’aperçu et l’adhésion : plus rien du groupe n’est affiché', async () => {
      const app = await openInvitation(LINK, BOB_SESSION, [previewOf()]);

      await app.join();
      await app.respond({ request: isInvitationAccept, reply: invalidLink });

      expect(app.main().getByText(INVALID)).toBeTruthy();
      expect(normalized(app.view.getByRole('main'))).not.toContain('Famille Martin');
      expect(app.router.url).toBe('/invitation');
      expect(pendingEntry()).toBeNull();
    });

    it.each([
      ['le groupe est complet', 'GROUP_FULL', 'Ce groupe a atteint 30 membres.'],
      [
        'le quota de groupes est atteint',
        'GROUP_QUOTA_REACHED',
        'Vous faites déjà partie de 10 groupes.',
      ],
    ])('explique le refus quand %s, sans proposer de rejoindre', async (_case, code, message) => {
      const app = await openInvitation(LINK, BOB_SESSION, [previewOf()]);

      await app.join();
      await app.respond({ request: isInvitationAccept, reply: groupProblem(409, code) });

      expect(app.main().getByText(message)).toBeTruthy();
      expect(app.main().queryByRole('button', { name: 'Rejoindre le groupe' })).toBeNull();
      expect(app.router.url).toBe('/invitation');
    });

    it.each([
      ['trop de requêtes', tooManyAttempts, 'Trop de requêtes. Réessayez dans 30 secondes.'],
      [
        'une coupure réseau',
        networkFailure,
        'Connexion au serveur impossible. Vérifiez votre réseau.',
      ],
    ])(
      'aperçu impossible (%s) : explique, garde le jeton, et Réessayer relit l’invitation',
      async (_case, failure, message) => {
        const app = await openInvitation(LINK, BOB_SESSION, [
          { request: isInvitationPreview, reply: failure },
        ]);
        const shown = [app.main().getByText(message) instanceof Element, app.buttons()];
        const retry = previewOf();

        await userEvent.click(app.main().getByRole('button', { name: 'Réessayer' }));
        await app.respond(retry);

        expect(shown).toEqual([true, ['Réessayer']]);
        expect(retry.bodies).toEqual([{ token: TOKEN }]);
        expect(app.main().getByRole('heading', { level: 2, name: ASK })).toBeTruthy();
        expect(pendingEntry()).toEqual({ token: TOKEN, savedAt: NOW });
      },
    );

    it('adhésion refusée pour trop de requêtes : explique, garde le jeton, et Réessayer relit l’aperçu', async () => {
      const app = await openInvitation(LINK, BOB_SESSION, [previewOf()]);
      await app.join();
      await app.respond({ request: isInvitationAccept, reply: tooManyAttempts });
      const shown = [
        app.main().getByText('Trop de requêtes. Réessayez dans 30 secondes.') instanceof Element,
        app.buttons(),
        pendingEntry(),
      ];

      await userEvent.click(app.main().getByRole('button', { name: 'Réessayer' }));
      await app.respond(previewOf());

      expect(shown).toEqual([true, ['Réessayer'], { token: TOKEN, savedAt: NOW }]);
      expect(app.buttons()).toEqual(['Rejoindre le groupe', 'Plus tard']);
    });
  });

  describe('le jeton reste secret', () => {
    it('le jeton ne voyage que dans le corps de l’aperçu et de l’adhésion, jamais dans une adresse ni l’historique', async () => {
      const { provider, sent } = recordRequests();
      const app = withInvitationPage(await openAccountApp(LINK, null, [], [fixedClock, provider]));

      await app.signInAs(BOB_SESSION, [previewOf()]);
      await app.join();
      await app.respond(
        { request: isInvitationAccept, reply: serveJson(aJoinedGroup()) },
        groupPageOf(),
      );

      expect(
        sent()
          .filter((req) => `${req.urlWithParams} ${JSON.stringify(req.body)}`.includes(TOKEN))
          .map((req) => [`${req.method} ${req.urlWithParams}`, req.body]),
      ).toEqual([
        ['POST /api/invitations/preview', { token: TOKEN }],
        ['POST /api/invitations/accept', { token: TOKEN }],
      ]);
      expect(app.router.url).toBe(GROUP_URL);
      const { path, state, entries } = addressBar();
      expect(path).toBe(GROUP_URL);
      expect(state).not.toContain(TOKEN);
      expect(lastEntryPath(entries)).toBe(GROUP_URL);
      expect(entries.filter((entry) => entry.includes(TOKEN))).toEqual([]);
      expect(pendingEntry()).toBeNull();
    });
  });

  describe('accessibilité', () => {
    it.each<[string, ExpectedRequest[], string]>([
      ['aperçu', [previewOf()], LINK],
      ['déjà membre', [previewOf(aMembershipPreview())], LINK],
      ['lien invalide', [{ request: isInvitationPreview, reply: invalidLink }], LINK],
      ['aucune invitation en attente', [], '/invitation'],
    ])('n’a aucune violation axe : %s', async (_state, onArrival, url) => {
      const app = await openInvitation(url, BOB_SESSION, onArrival);

      const results = await axe.run(app.root, AXE_OPTIONS);

      expect(app.main().getByRole('heading', { level: 1, name: 'Invitation' })).toBeTruthy();
      expect(
        results.violations.map(
          (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
        ),
      ).toEqual([]);
    });
  });
});
