import { Location } from '@angular/common';
import type { HttpRequest } from '@angular/common/http';
import type { EnvironmentProviders, Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import type { Recipe } from '../../../core/models/recipe.model';
import { toastStackOf } from '../../../core/notifications/testing/toast-stack';
import { hiddenBadgesIn } from '../../../shared/ui/testing/hidden-badges';
import {
  type ExpectedRequest,
  openAccountApp,
  startAccountApp,
} from '../../account/testing/account-app.harness';
import { type Reply, networkFailure, refuse } from '../../auth/testing/auth-page.harness';
import { aSessionBody } from '../../auth/testing/session-body.builder';
import { aCreateRecipeInput, aGroupRecipe } from '../../recipes/testing/recipe.builder';
import { CREATE, IMPORT } from '../../recipes/testing/write-failures';
import {
  ANA,
  AXE_OPTIONS,
  BOB,
  CLEO,
  GROUP_ID,
  GROUP_URL,
  type Person,
  compact,
  familleSeenBy,
  normalized,
  recordRequests,
} from '../testing/group-page.harness';
import {
  aGroupDetail,
  aGroupMember,
  aGroupRecipePage,
  aGroupSummary,
  groupProblem,
  groupRecipesReadOf,
  isAnyGroupRecipesRead,
  isGroupRead,
  isGroupRecipesRead,
  isGroupsRead,
  isMemberRemoval,
  noContent,
  serveJson,
} from '../testing/groups-http';

const FAMILLE = { id: GROUP_ID, name: 'Famille Martin' };
const JEUDI_ID = '0b7d3c1a-5e6f-4a7b-9c8d-1e2f3a4b5c6d';

const SECTION = 'Recettes du groupe';
const LOADING = 'Chargement des recettes…';
const EMPTY = 'Aucune recette n’est encore partagée avec ce groupe.';
const READ_FAILED = 'Les recettes du groupe n’ont pas pu être chargées.';
const MORE = 'Afficher plus de recettes';
const ADD_RECIPE = 'Ajouter une recette';
const STUDIO = /RECETTEFLIX\s+STUDIO/;
const MARMITON_SAMPLE = 'Tarte aux poireaux & lardons (Marmiton)';
const STUDIO_FOR_GROUP = `/recettes/nouvelle?groupe=${GROUP_ID}&depuis=groupe`;
const SERVICE_DOWN = 'Erreur : Le service est indisponible. Réessayez plus tard.';

const serverDown = refuse(500, { type: 'about:blank', title: 'Erreur interne', status: 500 });

const recipe = (id: string, title: string, overrides: Partial<Recipe> = {}): Recipe =>
  aGroupRecipe(FAMILLE, { id, title, ...overrides });

const numbered = (from: number, count: number): Recipe[] =>
  Array.from({ length: count }, (_, i) => recipe(`recette-${from + i}`, `Recette n°${from + i}`));

const titlesOf = (recipes: readonly Recipe[]): string[] => recipes.map(({ title }) => title);

const sessionOf = (viewer: Person) => aSessionBody({ id: viewer.id, name: viewer.name });

const groupArrival = (viewer: Person): ExpectedRequest => ({
  request: isGroupRead(GROUP_ID),
  reply: serveJson(familleSeenBy(viewer)),
});

const withGroupRecipes = <T extends Awaited<ReturnType<typeof startAccountApp>>>(app: T) => {
  const region = () => app.main().getByRole('region', { name: SECTION });
  const section = () => within(region());
  const items = () => section().queryAllByRole('listitem');
  const openButtons = () => items().map((item) => within(item).getByRole('link'));
  const titles = () => openButtons().map(normalized);
  const cardTexts = () => items().map((item) => compact(item.textContent));
  const more = () => section().queryByRole('button', { name: MORE });
  const nextRequest = (cursor: string) => app.pending(isGroupRecipesRead(GROUP_ID, cursor));
  const loadMore = async (cursor: string) => {
    const button = more();
    if (button === null) throw new Error('bouton « Afficher plus de recettes » attendu');
    await userEvent.click(button);
    return nextRequest(cursor);
  };
  const shown = (count: number) =>
    vi.waitFor(() => {
      TestBed.tick();
      expect(items()).toHaveLength(count);
    });
  const toasts = (): string[] => {
    const list = toastStackOf(app.root).queryByRole('list', { name: 'Notifications' });
    return list === null ? [] : within(list).getAllByRole('listitem').map(normalized);
  };
  return {
    ...app,
    region,
    section,
    items,
    openButtons,
    titles,
    cardTexts,
    more,
    nextRequest,
    loadMore,
    shown,
    toasts,
  };
};

const openGroupRecipes = async (
  firstPage: Reply,
  viewer: Person = BOB,
  providers: readonly (Provider | EnvironmentProviders)[] = [],
) =>
  withGroupRecipes(
    await openAccountApp(
      GROUP_URL,
      sessionOf(viewer),
      [groupArrival(viewer), { request: isGroupRecipesRead(GROUP_ID), reply: firstPage }],
      providers,
    ),
  );

const serving = (recipes: readonly Recipe[], nextCursor: string | null = null): Reply =>
  serveJson(aGroupRecipePage(recipes, nextCursor));

describe('GroupRecipes — recettes sur la page du groupe', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  describe('lecture', () => {
    it('demande la première page du groupe, 12 recettes à la fois, sans curseur', async () => {
      const app = await startAccountApp(GROUP_URL, sessionOf(BOB));
      await app.answer(groupArrival(BOB));

      const first = await app.pending(isGroupRecipesRead(GROUP_ID));

      expect(groupRecipesReadOf(first.request)).toEqual({
        groupId: GROUP_ID,
        cursor: null,
        limit: '12',
      });
      first.flush(aGroupRecipePage());
      await app.settle();
    });

    it('annonce le chargement dans une région de statut, sans liste, jusqu’à la réponse', async () => {
      const app = withGroupRecipes(await startAccountApp(GROUP_URL, sessionOf(BOB)));
      await app.answer(groupArrival(BOB));
      const first = await app.pending(isGroupRecipesRead(GROUP_ID));
      TestBed.tick();

      const status = app.section().getByRole('status');
      const statusText = normalized(status);
      const listWhileLoading = app.section().queryByRole('list');
      first.flush(aGroupRecipePage([recipe('soupe', 'Soupe au pistou')]));
      await app.settle();

      expect(statusText).toBe(LOADING);
      expect(listWhileLoading).toBeNull();
      expect(app.section().queryByText(LOADING)).toBeNull();
      expect(app.titles()).toEqual(['Soupe au pistou']);
    });

    it('liste les recettes dans l’ordre servi par le serveur, sans les retrier', async () => {
      const served = [
        recipe('soupe', 'Soupe au pistou'),
        recipe('blanquette', 'Blanquette de veau'),
        recipe('tarte', 'Tarte aux poireaux'),
      ];

      const { titles } = await openGroupRecipes(serving(served));

      expect(titles()).toEqual(['Soupe au pistou', 'Blanquette de veau', 'Tarte aux poireaux']);
    });

    it('montre sur chaque carte le titre, puis la catégorie, puis la durée totale', async () => {
      const soupe = recipe('soupe', 'Soupe au pistou', {
        category: 'Végétarien',
        prepTimeMinutes: 15,
        cookTimeMinutes: 20,
      });
      const tarte = recipe('tarte', 'Tarte aux poireaux', {
        category: 'Classiques & Terroir',
        prepTimeMinutes: 30,
        cookTimeMinutes: 45,
      });

      const { cardTexts } = await openGroupRecipes(serving([soupe, tarte]));

      expect(cardTexts()).toEqual(
        ['Soupe au pistou Végétarien 35 min', 'Tarte aux poireaux Classiques & Terroir 75 min'].map(
          compact,
        ),
      );
    });

    it('nomme le lien de chaque carte par le seul titre et le mène à l’adresse de la recette', async () => {
      const { section, openButtons } = await openGroupRecipes(
        serving([recipe('soupe', 'Soupe au pistou'), recipe('tarte', 'Tarte aux poireaux')]),
      );

      expect(openButtons()).toEqual([
        section().getByRole('link', { name: 'Soupe au pistou' }),
        section().getByRole('link', { name: 'Tarte aux poireaux' }),
      ]);
      expect(openButtons().map((link) => link.getAttribute('href'))).toEqual([
        '/recettes/soupe',
        '/recettes/tarte',
      ]);
    });

    it('marque « Masqué » la recette masquée que l’autrice reçoit encore, toujours ouvrable', async () => {
      const hiddenSoupe = recipe('soupe', 'Soupe au pistou', {
        hiddenAt: '2026-11-13T09:30:00.000Z',
      });

      const { items, section } = await openGroupRecipes(
        serving([hiddenSoupe, recipe('tarte', 'Tarte aux poireaux')]),
        ANA,
      );

      expect(items().map((item) => hiddenBadgesIn(item).length)).toEqual([1, 0]);
      expect(section().getByRole('link', { name: 'Soupe au pistou' })).toBeTruthy();
    });

    it('annonce l’absence de recette partagée, sans liste ni « Afficher plus »', async () => {
      const { section, more } = await openGroupRecipes(serving([]));

      expect(normalized(section().getByText(EMPTY))).toBe(EMPTY);
      expect(section().queryByRole('list')).toBeNull();
      expect(more()).toBeNull();
    });
  });

  describe('ouvrir une recette', () => {
    it('ouvre la fiche complète de la recette choisie', async () => {
      const soupe = recipe('soupe', 'Soupe au pistou', {
        synopsis: 'Basilic du jardin et légumes du marché.',
      });
      const app = await openGroupRecipes(serving([soupe, recipe('tarte', 'Tarte aux poireaux')]));

      await userEvent.click(app.section().getByRole('link', { name: 'Soupe au pistou' }));
      await app.settle();

      expect(app.view.getByRole('button', { name: 'Fermer' })).toBeTruthy();
      expect(
        app.view
          .getAllByRole('heading', { level: 2 })
          .map(normalized)
          .filter((text) => text === 'Soupe au pistou'),
      ).toEqual(['Soupe au pistou']);
      expect(app.view.getByText('Basilic du jardin et légumes du marché.')).toBeTruthy();
      expect(app.router.url).toBe(GROUP_URL);
    });
  });

  describe('« Afficher plus de recettes »', () => {
    it('ajoute la page suivante à la suite, sans doublon, puis retire le bouton en fin de liste', async () => {
      const app = await openGroupRecipes(serving(numbered(0, 12), 'suite-1'));
      const firstPage = app.titles();

      (await app.loadMore('suite-1')).flush(aGroupRecipePage(numbered(12, 12), 'suite-2'));
      await app.shown(24);
      const twoPages = app.titles();
      const moreAfterTwo = app.more();
      (await app.loadMore('suite-2')).flush(aGroupRecipePage(numbered(24, 2)));
      await app.shown(26);
      await app.settle();

      expect(firstPage).toEqual(titlesOf(numbered(0, 12)));
      expect(twoPages).toEqual(titlesOf(numbered(0, 24)));
      expect(moreAfterTwo).not.toBeNull();
      expect(app.titles()).toEqual(titlesOf(numbered(0, 26)));
      expect(app.more()).toBeNull();
    });

    it('demande la page suivante au curseur reçu, 12 recettes à la fois', async () => {
      const app = await openGroupRecipes(serving(numbered(0, 12), 'suite-1'));

      const next = await app.loadMore('suite-1');

      expect(groupRecipesReadOf(next.request)).toEqual({
        groupId: GROUP_ID,
        cursor: 'suite-1',
        limit: '12',
      });
      next.flush(aGroupRecipePage());
      await app.settle();
    });

    it('décrit le bouton par le nombre de recettes déjà affichées', async () => {
      const app = await openGroupRecipes(serving(numbered(0, 12), 'suite-1'));
      const before = app.section().getByRole('button', {
        name: MORE,
        description: '12 recettes affichées',
      });

      (await app.loadMore('suite-1')).flush(aGroupRecipePage(numbered(12, 3), 'suite-2'));
      await app.shown(15);
      await app.settle();

      expect(before).toBeTruthy();
      expect(
        app.section().getByRole('button', { name: MORE, description: '15 recettes affichées' }),
      ).toBeTruthy();
    });

    it('porte le focus sur la première recette ajoutée', async () => {
      const app = await openGroupRecipes(serving(numbered(0, 12), 'suite-1'));

      (await app.loadMore('suite-1')).flush(aGroupRecipePage(numbered(12, 3)));
      await app.shown(15);
      await app.settle();

      await vi.waitFor(() => {
        expect(document.activeElement).toBe(app.openButtons()[12]);
      });
      expect(normalized(app.openButtons()[12] ?? document.body)).toBe('Recette n°12');
    });

    it('ne charge qu’une page pour un double clic', async () => {
      const app = await openGroupRecipes(serving(numbered(0, 12), 'suite-1'));
      const button = app.more();
      if (button === null) throw new Error('bouton « Afficher plus de recettes » attendu');

      await userEvent.dblClick(button);
      const next = await app.nextRequest('suite-1');
      TestBed.tick();
      const concurrent = app.httpMock.match(isGroupRecipesRead(GROUP_ID, 'suite-1'));
      next.flush(aGroupRecipePage(numbered(12, 2)));
      await app.shown(14);
      await app.settle();

      expect(concurrent).toEqual([]);
      expect(app.titles()).toEqual(titlesOf(numbered(0, 14)));
    });

    it('notifie l’échec, garde la liste et permet de redemander la même page', async () => {
      const app = await openGroupRecipes(serving(numbered(0, 12), 'suite-1'));

      serverDown(await app.loadMore('suite-1'));
      await vi.waitFor(() => {
        TestBed.tick();
        expect(app.toasts()).toEqual([SERVICE_DOWN]);
      });
      await app.settle();
      const afterFailure = app.titles();
      const retry = await app.loadMore('suite-1');
      retry.flush(aGroupRecipePage(numbered(12, 1)));
      await app.shown(13);
      await app.settle();

      expect(afterFailure).toEqual(titlesOf(numbered(0, 12)));
      expect(app.titles()).toEqual(titlesOf(numbered(0, 13)));
    });
  });

  describe('échec de lecture', () => {
    it.each([
      { label: 'une erreur serveur', reply: serverDown },
      { label: 'une panne réseau', reply: networkFailure },
    ])(
      'annonce l’échec sur $label dans la section, sans notification, la page du groupe restant lisible',
      async ({ reply }) => {
        const app = await openGroupRecipes(reply);

        expect(normalized(app.section().getByRole('alert'))).toBe(READ_FAILED);
        expect(app.section().getByRole('button', { name: 'Réessayer' })).toBeTruthy();
        expect(app.section().queryByText(EMPTY)).toBeNull();
        expect(app.items()).toEqual([]);
        expect(app.toasts()).toEqual([]);
        expect(app.main().getByRole('heading', { level: 1, name: 'Famille Martin' })).toBeTruthy();
      },
    );

    it('relit la première page par « Réessayer »', async () => {
      const app = await openGroupRecipes(serverDown);

      await userEvent.click(app.section().getByRole('button', { name: 'Réessayer' }));
      await app.respond({
        request: isGroupRecipesRead(GROUP_ID),
        reply: serving([recipe('soupe', 'Soupe au pistou')]),
      });

      expect(app.titles()).toEqual(['Soupe au pistou']);
      expect(app.section().queryByRole('alert')).toBeNull();
    });
  });

  describe('retrait d’un membre par la propriétaire', () => {
    const galette = recipe('galette', 'Galette de Bob');
    const soupe = recipe('soupe', 'Soupe au pistou');

    const groupRecipeReadsAfter = (
      sent: readonly HttpRequest<unknown>[],
      action: (req: HttpRequest<unknown>) => boolean,
    ): HttpRequest<unknown>[] | null => {
      const at = sent.map(action).lastIndexOf(true);
      return at === -1 ? null : sent.slice(at + 1).filter(isAnyGroupRecipesRead);
    };

    const openAsOwner = async () => {
      const log = recordRequests();
      const app = await openGroupRecipes(serving([galette, soupe]), ANA, [log.provider]);
      const askToRemoveBob = async () => {
        await userEvent.click(
          app.main().getByRole('button', { name: 'Retirer', description: BOB.name }),
        );
        await app.settle();
        return within(app.view.getByRole('alertdialog'));
      };
      return { app, log, askToRemoveBob };
    };

    it('relit la liste depuis la première page, une seule fois, sans la recette du membre retiré', async () => {
      const { app, log, askToRemoveBob } = await openAsOwner();
      const dialog = await askToRemoveBob();

      await userEvent.click(dialog.getByRole('button', { name: 'Retirer' }));
      await app.respond(
        { request: isMemberRemoval(GROUP_ID, BOB.id), reply: noContent },
        { request: isGroupRead(GROUP_ID), reply: serveJson(familleSeenBy(ANA, [ANA, CLEO])) },
        { request: isGroupRecipesRead(GROUP_ID), reply: serving([soupe]) },
      );

      expect(
        groupRecipeReadsAfter(log.sent(), isMemberRemoval(GROUP_ID, BOB.id))?.map(
          groupRecipesReadOf,
        ),
      ).toEqual([{ groupId: GROUP_ID, cursor: null, limit: '12' }]);
      expect(app.titles()).toEqual(['Soupe au pistou']);
    });

    it('ne relit pas la liste quand le retrait est annulé', async () => {
      const { app, log, askToRemoveBob } = await openAsOwner();
      const before = log.sent().filter(isAnyGroupRecipesRead).length;
      const dialog = await askToRemoveBob();

      await userEvent.click(dialog.getByRole('button', { name: 'Annuler' }));
      await app.settle();

      expect(log.sent().filter(isAnyGroupRecipesRead)).toHaveLength(before);
      expect(app.titles()).toEqual(['Galette de Bob', 'Soupe au pistou']);
    });

    it('ne relit pas la liste quand le serveur refuse le retrait', async () => {
      const { app, log, askToRemoveBob } = await openAsOwner();
      const dialog = await askToRemoveBob();

      await userEvent.click(dialog.getByRole('button', { name: 'Retirer' }));
      await app.respond({
        request: isMemberRemoval(GROUP_ID, BOB.id),
        reply: groupProblem(403, 'GROUP_OWNER_ONLY'),
      });

      expect(groupRecipeReadsAfter(log.sent(), isMemberRemoval(GROUP_ID, BOB.id))).toEqual([]);
      expect(app.titles()).toEqual(['Galette de Bob', 'Soupe au pistou']);
    });
  });

  describe('changer de groupe', () => {
    it('repart de la première page du groupe ouvert ensuite, sans les recettes du précédent', async () => {
      const app = await openGroupRecipes(serving(numbered(0, 12), 'suite-1'));
      const jeudi = aGroupDetail({
        id: JEUDI_ID,
        name: 'Amis du jeudi',
        viewerRole: 'member',
        members: [aGroupMember({ id: BOB.id, name: BOB.name, role: 'member' })],
      });
      const croque = aGroupRecipe(
        { id: JEUDI_ID, name: 'Amis du jeudi' },
        { id: 'croque', title: 'Croque du jeudi' },
      );

      await app.router.navigateByUrl(`/groupes/${JEUDI_ID}`);
      await app.respond(
        { request: isGroupRead(JEUDI_ID), reply: serveJson(jeudi) },
        { request: isGroupRecipesRead(JEUDI_ID), reply: serving([croque]) },
      );

      expect(app.main().getByRole('heading', { level: 1, name: 'Amis du jeudi' })).toBeTruthy();
      expect(app.titles()).toEqual(['Croque du jeudi']);
      expect(app.more()).toBeNull();
    });
  });

  describe('ajouter une recette', () => {
    const addLink = (app: ReturnType<typeof withGroupRecipes>) =>
      app.section().queryByRole('link', { name: ADD_RECIPE });

    it.each([
      { state: 'des recettes partagées', reply: serving([recipe('soupe', 'Soupe au pistou')]) },
      { state: 'aucune recette partagée', reply: serving([]) },
    ])('propose d’ajouter une recette au groupe avec $state', async ({ reply }) => {
      const app = await openGroupRecipes(reply);

      expect(
        app
          .section()
          .getAllByRole('link')
          .filter((link) => !link.closest('li'))
          .map(normalized),
      ).toEqual([ADD_RECIPE]);
      expect(addLink(app)?.getAttribute('href')).toBe(STUDIO_FOR_GROUP);
    });

    it('ne propose pas d’ajouter une recette pendant la lecture de la liste', async () => {
      const app = withGroupRecipes(await startAccountApp(GROUP_URL, sessionOf(BOB)));
      await app.answer(groupArrival(BOB));
      const first = await app.pending(isGroupRecipesRead(GROUP_ID));
      TestBed.tick();

      const whileLoading = addLink(app);
      first.flush(aGroupRecipePage());
      await app.settle();

      expect(whileLoading).toBeNull();
      expect(addLink(app)).not.toBeNull();
    });

    it('ne propose que « Réessayer » quand la liste n’a pas pu être lue', async () => {
      const app = await openGroupRecipes(serverDown);

      expect(app.section().queryAllByRole('link')).toEqual([]);
      expect(app.section().getByRole('button', { name: 'Réessayer' })).toBeTruthy();
    });

    it('ouvre la fenêtre d’ajout avec ce groupe déjà choisi dans « Visible par »', async () => {
      const app = await openGroupRecipes(serving([]));
      const link = addLink(app);
      if (link === null) throw new Error('lien « Ajouter une recette » attendu');

      await userEvent.click(link);
      await app.respond({
        request: isGroupsRead,
        reply: serveJson([
          aGroupSummary({ id: JEUDI_ID, name: 'Amis du jeudi', role: 'member' }),
          aGroupSummary({ id: GROUP_ID, name: 'Famille Martin', role: 'member' }),
        ]),
      });

      const studio = within(app.view.getByRole('dialog', { name: STUDIO }));
      const visibleTo = studio.getByRole('combobox', { name: 'Visible par' });
      expect(TestBed.inject(Location).path(true)).toBe(STUDIO_FOR_GROUP);
      expect(Array.from((visibleTo as HTMLSelectElement).selectedOptions).map(normalized)).toEqual([
        'Famille Martin',
      ]);
    });

    describe('retour sur la page du groupe', () => {
      const SAMPLE_TITLE = 'Tarte aux poireaux de Mamie';

      const openStudioFromSection = async (shared: readonly Recipe[]) => {
        const app = await openGroupRecipes(serving(shared));
        const link = addLink(app);
        if (link === null) throw new Error('lien « Ajouter une recette » attendu');
        await userEvent.click(link);
        await app.respond({
          request: isGroupsRead,
          reply: serveJson([
            aGroupSummary({ id: GROUP_ID, name: 'Famille Martin', role: 'member' }),
          ]),
        });
        return { app, studio: within(app.view.getByRole('dialog', { name: STUDIO })) };
      };
      const backOnGroupPage = async (
        app: ReturnType<typeof withGroupRecipes>,
        shared: readonly Recipe[],
      ): Promise<void> => {
        await vi.waitFor(() => {
          TestBed.tick();
          expect(TestBed.inject(Location).path(true)).toBe(GROUP_URL);
        });
        await app.respond(groupArrival(BOB), {
          request: isGroupRecipesRead(GROUP_ID),
          reply: serving(shared),
        });
      };

      it('ramène sur la page du groupe quand on ferme la fenêtre d’ajout', async () => {
        const soupe = recipe('soupe', 'Soupe au pistou');
        const { app, studio } = await openStudioFromSection([soupe]);

        await userEvent.click(studio.getByRole('button', { name: 'Fermer' }));
        await backOnGroupPage(app, [soupe]);

        expect(app.view.queryByRole('dialog', { name: STUDIO })).toBeNull();
        expect(app.titles()).toEqual(['Soupe au pistou']);
      });

      it('ramène sur la page du groupe après publication, la recette ajoutée dans la section', async () => {
        const soupe = recipe('soupe', 'Soupe au pistou');
        const { app, studio } = await openStudioFromSection([soupe]);
        await userEvent.click(studio.getByRole('button', { name: MARMITON_SAMPLE }));
        await app.answer({
          request: IMPORT,
          reply: serveJson(aCreateRecipeInput({ title: SAMPLE_TITLE })),
        });
        await app.settle();

        await userEvent.click(studio.getByRole('button', { name: 'Publier sur RecetteFlix' }));
        const creation = await app.pending(CREATE);
        const created = recipe('tarte', SAMPLE_TITLE);
        creation.flush(created, { status: 201, statusText: 'Created' });
        await backOnGroupPage(app, [created, soupe]);

        expect(app.view.queryByRole('dialog', { name: STUDIO })).toBeNull();
        expect(app.titles()).toEqual([SAMPLE_TITLE, 'Soupe au pistou']);
      });
    });
  });

  describe('accessibilité', () => {
    it('place la section, titrée « Recettes du groupe », avant les membres', async () => {
      const { main } = await openGroupRecipes(serving([recipe('soupe', 'Soupe au pistou')]));

      expect(main().getAllByRole('heading', { level: 2 }).map(normalized).slice(0, 2)).toEqual([
        SECTION,
        'Membres (3 sur 30)',
      ]);
    });

    it.each([
      {
        state: 'une liste à compléter, dont une recette masquée',
        reply: serving(
          [
            recipe('soupe', 'Soupe au pistou', { hiddenAt: '2026-11-13T09:30:00.000Z' }),
            ...numbered(1, 11),
          ],
          'suite-1',
        ),
      },
      { state: 'aucune recette partagée', reply: serving([]) },
      { state: 'un échec de lecture', reply: serverDown },
    ])('ne présente aucune violation WCAG 2.2 AA avec $state', async ({ reply }) => {
      const app = await openGroupRecipes(reply, ANA);

      const results = await axe.run(app.root, AXE_OPTIONS);

      expect(app.region()).toBeTruthy();
      expect(
        results.violations.map(
          (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
        ),
      ).toEqual([]);
    });
  });
});
