import { assert } from 'vitest';
import { DeferBlockBehavior, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { render, screen, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { RecipeDetailModalComponent } from './recipe-detail-modal';
import { CookingModeComponent } from '../cooking-mode/cooking-mode';
import type { Recipe } from '../../core/models/recipe.model';
import { ConfirmDialog } from '../../shared/ui/dialog/confirm-dialog';
import { ToastStack } from '../../shared/ui/toasts/toast-stack';
import { asDialog, openedAsModal } from '../../../testing/dialog-polyfill';
import { RecipeService } from '../../core/services/recipe.service';
import { NotificationStore } from '../../core/notifications/notification-store';
import { shownNotices } from '../../core/notifications/testing/shown-notices';
import { RecipeGateway } from '../../features/recipes/domain/gateways/recipe.gateway';
import { HttpRecipeGateway } from '../../features/recipes/infra/http-recipe.gateway';
import { AuthGateway } from '../../features/auth/domain/auth.gateway';
import { HttpAuthGateway } from '../../features/auth/infra/http-auth.gateway';
import { type Reply, answerSession, refuse } from '../../features/auth/testing/auth-page.harness';
import { aSessionBody } from '../../features/auth/testing/session-body.builder';
import {
  FAMILLE_MARTIN,
  aGroupRecipe,
  aPrivateRecipe,
  aRatedRecipe,
  aRecipe,
} from '../../features/recipes/testing/recipe.builder';
import { ratingBadgeParts, ratingBadgesIn, scoreIn } from '../../shared/ui/testing/rating-badges';
import {
  visibilityBadgeParts,
  visibilityBadgeTitle,
  visibilityBadgesIn,
  visibilityLabelsIn,
} from '../../shared/ui/testing/visibility-badges';
import { LIST, deletion } from '../../features/recipes/testing/write-failures';
import { FavoritesGateway } from '../../features/favorites/domain/favorites.gateway';
import { HttpFavoritesGateway } from '../../features/favorites/infra/http-favorites.gateway';
import { FavoritesStore } from '../../features/favorites/favorites.store';
import {
  answerAccountFavorites,
  favoriteButtonName,
  removeFavorite,
} from '../../features/favorites/testing/favorites-http';
import type { VoteTally } from '../../core/models/recipe-vote.model';
import { VotesGateway } from '../../features/recipe-feedback/domain/votes.gateway';
import { HttpVotesGateway } from '../../features/recipe-feedback/infra/http-votes.gateway';
import { CommentsGateway } from '../../features/recipe-feedback/domain/comments.gateway';
import { HttpCommentsGateway } from '../../features/recipe-feedback/infra/http-comments.gateway';
import {
  aTally,
  answerComments,
  answerVotes,
  castVote,
  isVotesRead,
  retractVote,
} from '../../features/recipe-feedback/testing/feedback-http';

// Les modales de la fiche, de la confirmation et des notifications sont sœurs, comme dans le shell.
const SHELL_MODALS =
  '<app-recipe-detail-modal /><app-cooking-mode /><app-confirm-dialog /><app-toast-stack />';

const openDetailOf = async (
  canEdit: boolean,
  accountFavorites: readonly string[] = [],
  otherRecipes: readonly Recipe[] = [],
  tally: VoteTally = aTally(),
) =>
  openFicheOf(aRecipe({ id: 'r-1', title: 'Gratin de la maison', canEdit }), {
    accountFavorites,
    otherRecipes,
    tally,
  });

interface FicheOptions {
  readonly session?: object;
  readonly accountFavorites?: readonly string[];
  readonly otherRecipes?: readonly Recipe[];
  readonly tally?: VoteTally;
  readonly answerCatalogue?: Reply;
}

const openFicheOf = async (
  recipe: Recipe,
  {
    session = aSessionBody(),
    accountFavorites = [],
    otherRecipes = [],
    tally = aTally(),
    answerCatalogue = (req) => {
      req.flush([recipe, ...otherRecipes]);
    },
  }: FicheOptions = {},
) => {
  const { fixture } = await render(SHELL_MODALS, {
    deferBlockBehavior: DeferBlockBehavior.Playthrough,
    imports: [RecipeDetailModalComponent, CookingModeComponent, ConfirmDialog, ToastStack],
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: RecipeGateway, useClass: HttpRecipeGateway },
      { provide: AuthGateway, useClass: HttpAuthGateway },
      { provide: FavoritesGateway, useClass: HttpFavoritesGateway },
      { provide: VotesGateway, useClass: HttpVotesGateway },
      { provide: CommentsGateway, useClass: HttpCommentsGateway },
    ],
  });
  const httpMock = TestBed.inject(HttpTestingController);
  await answerSession(httpMock, session);
  TestBed.tick();
  answerCatalogue(httpMock.expectOne(LIST));
  await answerAccountFavorites(httpMock, accountFavorites);
  await fixture.whenStable();

  TestBed.inject(RecipeService).openRecipeDetail(recipe);
  const votesRead = await vi.waitFor(() => {
    TestBed.tick();
    return httpMock.expectOne(isVotesRead);
  });
  votesRead.flush(tally);
  await answerComments(httpMock);
  await fixture.whenStable();
  const view = within(fixture.nativeElement as HTMLElement);
  expect(view.getByRole('heading', { name: recipe.title })).toBeTruthy();
  return { view, httpMock, fixture };
};

describe('RecipeDetailModalComponent — suppression réservée à l’auteur', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('ne propose pas de supprimer une recette que le lecteur ne peut pas modifier', async () => {
    const { view } = await openDetailOf(false);

    expect(view.queryByRole('button', { name: 'Supprimer cette recette' })).toBeNull();
  });

  it('propose de supprimer une recette que le lecteur peut modifier', async () => {
    const { view } = await openDetailOf(true);

    expect(view.getByRole('button', { name: 'Supprimer cette recette' })).toBeTruthy();
  });
});

describe('RecipeDetailModalComponent — bouton « Ma liste »', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('indique que la recette est dans les favoris du compte', async () => {
    const { view } = await openDetailOf(false, ['r-1']);

    const button = view.getByRole('button', { name: favoriteButtonName('Gratin de la maison') });
    expect(button.getAttribute('aria-pressed')).toBe('true');
  });

  it('retire la recette des favoris du compte, sous le même nom accessible', async () => {
    const { view, httpMock, fixture } = await openDetailOf(false, ['r-1']);

    await userEvent.click(
      view.getByRole('button', { name: favoriteButtonName('Gratin de la maison') }),
    );
    (await vi.waitFor(() => httpMock.expectOne(removeFavorite('r-1')))).flush(null, {
      status: 204,
      statusText: 'No Content',
    });
    await fixture.whenStable();

    const button = view.getByRole('button', { name: favoriteButtonName('Gratin de la maison') });
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(TestBed.inject(FavoritesStore).has('r-1')).toBe(false);
  });
});

describe('RecipeDetailModalComponent — pouces de la recette', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('affiche dans la fiche les compteurs servis et le pouce du membre', async () => {
    const { view } = await openDetailOf(false, [], [], aTally({ up: 3, down: 1, mine: 1 }));

    expect(view.getByRole('button', { name: 'J’aime 3' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    expect(view.getByRole('button', { name: 'Je n’aime pas 1' }).getAttribute('aria-pressed')).toBe(
      'false',
    );
  });
});

describe('RecipeDetailModalComponent — Échap dans le formulaire de commentaire', () => {
  afterEach(() => {
    localStorage.clear();
  });

  const commentField = (view: Awaited<ReturnType<typeof openDetailOf>>['view']) =>
    vi.waitFor(() => {
      TestBed.tick();
      return view.getByRole('textbox', { name: 'Votre commentaire' });
    });

  it('garde la fiche ouverte et le brouillon sur Échap pendant l’écriture d’un commentaire', async () => {
    const { view, fixture } = await openDetailOf(false);
    await userEvent.click(await commentField(view));
    await userEvent.paste('Brouillon en cours');

    await userEvent.keyboard('{Escape}');
    await fixture.whenStable();

    expect(view.queryByRole('heading', { level: 2, name: 'Gratin de la maison' })).not.toBeNull();
    expect(await commentField(view)).toHaveProperty('value', 'Brouillon en cours');
  });

  it('ferme la fiche sur Échap depuis un formulaire de commentaire vide', async () => {
    const { view, fixture } = await openDetailOf(false);
    await userEvent.click(await commentField(view));

    await userEvent.keyboard('{Escape}');
    await fixture.whenStable();

    expect(view.queryByRole('heading', { level: 2, name: 'Gratin de la maison' })).toBeNull();
  });
});

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;

const CONFIRMATION = 'Supprimer « Gratin de la maison » ?';

const openDeletionOfMine = async () => {
  const detail = await openDetailOf(true, [], [aRecipe({ id: 'r-2', title: 'Soupe au pistou' })]);
  const { view, fixture } = detail;
  const ficheTitle = () => view.queryByRole('heading', { level: 2, name: 'Gratin de la maison' });
  const confirmations = () => view.queryAllByRole('alertdialog');
  const askToDelete = async () => {
    const opener = view.getByRole('button', { name: 'Supprimer cette recette' });
    await userEvent.click(opener);
    await fixture.whenStable();
    const dialog = asDialog(view.getByRole('alertdialog', { name: CONFIRMATION }));
    return { opener, dialog, inside: within(dialog) };
  };
  return { ...detail, ficheTitle, confirmations, askToDelete };
};

const DISMISSALS = [
  [
    'Échap',
    async () => {
      await userEvent.keyboard('{Escape}');
    },
  ],
  [
    '« Annuler »',
    async (dialog: HTMLDialogElement) => {
      await userEvent.click(within(dialog).getByRole('button', { name: 'Annuler' }));
    },
  ],
  [
    'un clic sur le fond de la confirmation',
    async (dialog: HTMLDialogElement) => {
      await userEvent.click(dialog);
    },
  ],
] as const;

describe('RecipeDetailModalComponent — confirmation de suppression', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('ouvre au-dessus de la fiche une confirmation modale nommée par la recette, focus sur « Annuler »', async () => {
    const { view, ficheTitle, askToDelete } = await openDeletionOfMine();
    const { dialog, inside } = await askToDelete();

    expect(
      view.getByRole('alertdialog', {
        name: CONFIRMATION,
        description: 'Cette action est définitive.',
      }),
    ).toBe(dialog);
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(openedAsModal(dialog)).toBe(true);
    expect(inside.getAllByRole('button').map((button) => button.textContent.trim())).toEqual([
      'Annuler',
      'Supprimer',
    ]);
    expect(document.activeElement).toBe(inside.getByRole('button', { name: 'Annuler' }));
    expect(ficheTitle()).not.toBeNull();
  });

  it.each(DISMISSALS)(
    'ne supprime rien et garde la fiche ouverte sur %s',
    async (_way, dismiss) => {
      const { httpMock, fixture, ficheTitle, confirmations, askToDelete } =
        await openDeletionOfMine();
      const { dialog } = await askToDelete();

      await dismiss(dialog);
      await fixture.whenStable();

      httpMock.expectNone(deletion('r-1'));
      expect(confirmations()).toEqual([]);
      expect(ficheTitle()).not.toBeNull();
    },
  );

  it.each(DISMISSALS)(
    'rend le focus au bouton « Supprimer cette recette » de la fiche sur %s',
    async (_way, dismiss) => {
      const { fixture, askToDelete } = await openDeletionOfMine();
      const { opener, dialog } = await askToDelete();

      await dismiss(dialog);
      await fixture.whenStable();

      expect(document.activeElement).toBe(opener);
    },
  );

  it('ferme la fiche sur un second Échap, une fois la confirmation annulée', async () => {
    const { httpMock, fixture, ficheTitle, confirmations, askToDelete } =
      await openDeletionOfMine();
    await askToDelete();
    await userEvent.keyboard('{Escape}');
    await fixture.whenStable();
    expect(ficheTitle()).not.toBeNull();

    await userEvent.keyboard('{Escape}');
    await fixture.whenStable();

    expect(ficheTitle()).toBeNull();
    expect(confirmations()).toEqual([]);
    httpMock.expectNone(deletion('r-1'));
  });

  it('supprime après « Supprimer », ferme la fiche et retire la recette du catalogue', async () => {
    const { httpMock, fixture, ficheTitle, confirmations, askToDelete } =
      await openDeletionOfMine();
    const { inside } = await askToDelete();

    await userEvent.click(inside.getByRole('button', { name: 'Supprimer' }));
    (await vi.waitFor(() => httpMock.expectOne(deletion('r-1')))).flush({ id: 'r-1' });
    await fixture.whenStable();

    expect(confirmations()).toEqual([]);
    expect(ficheTitle()).toBeNull();
    expect(
      TestBed.inject(RecipeService)
        .recipes()
        .map((recipe) => recipe.id),
    ).toEqual(['r-2']);
  });

  it('annonce la suppression par la notification « Recette supprimée. »', async () => {
    const { view, httpMock, fixture, askToDelete } = await openDeletionOfMine();
    const { inside } = await askToDelete();

    await userEvent.click(inside.getByRole('button', { name: 'Supprimer' }));
    (await vi.waitFor(() => httpMock.expectOne(deletion('r-1')))).flush({ id: 'r-1' });
    await fixture.whenStable();

    expect(
      within(view.getByRole('list', { name: 'Notifications' }))
        .getAllByRole('listitem')
        .map((toast) => toast.textContent.replace(/\s+/g, ' ').trim()),
    ).toEqual(['Succès : Recette supprimée.']);
  });

  it('ne présente aucune violation WCAG 2.2 AA détectable par axe, confirmation ouverte sur la fiche', async () => {
    const { fixture, askToDelete } = await openDeletionOfMine();
    await askToDelete();

    const results = await axe.run(fixture.nativeElement as HTMLElement, AXE_OPTIONS);

    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});

const HIDDEN_NOTICE = 'Masqué par la modération';
const AUTHOR_MENTION = 'Seuls vous et l’administration le voyez.';
const textOf = (element: HTMLElement) => element.textContent.replace(/\s+/g, ' ').trim();

describe('RecipeDetailModalComponent — recette masquée', () => {
  const hiddenGratin = (canEdit: boolean) =>
    aRecipe({
      id: 'r-1',
      title: 'Gratin de la maison',
      canEdit,
      hiddenAt: '2026-11-13T09:30:00.000Z',
    });
  const ADMIN = aSessionBody({
    id: 'user-admin',
    name: 'Admin',
    role: 'admin',
    twoFactorEnabled: true,
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('affiche à l’autrice, sous le titre, le bandeau « Masqué par la modération » avec la mention qu’elle seule et l’administration la voient', async () => {
    const { view } = await openFicheOf(hiddenGratin(true));

    const notes = view.getAllByRole('note');
    expect(notes).toHaveLength(1);
    const [note] = notes;
    assert(note, 'un bandeau attendu');
    expect(within(note).getByText(HIDDEN_NOTICE)).toBeTruthy();
    expect(within(note).getByText(AUTHOR_MENTION)).toBeTruthy();
    expect(within(note).queryAllByRole('img')).toEqual([]);
    const title = view.getByRole('heading', { level: 2, name: 'Gratin de la maison' });
    expect(title.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it('affiche à l’admin le même bandeau, sans la mention réservée à l’autrice', async () => {
    const { view } = await openFicheOf(hiddenGratin(false), { session: ADMIN });

    expect(view.getAllByRole('note').map(textOf)).toEqual([HIDDEN_NOTICE]);
  });

  it('n’affiche aucun bandeau pour une recette visible', async () => {
    const { view } = await openDetailOf(true);

    expect(view.queryAllByRole('note')).toEqual([]);
  });

  it('ne propose pas « Rétablir » à l’autrice', async () => {
    const { view } = await openFicheOf(hiddenGratin(true));

    expect(view.queryAllByRole('button', { name: /Rétablir/ })).toEqual([]);
  });

  it('ne présente aucune violation WCAG 2.2 AA détectable par axe avec le bandeau', async () => {
    const { view, fixture } = await openFicheOf(hiddenGratin(true));

    const results = await axe.run(fixture.nativeElement as HTMLElement, AXE_OPTIONS);

    expect(view.getAllByRole('note')).toHaveLength(1);
    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});

describe('RecipeDetailModalComponent — titres similaires', () => {
  const sameCategory = ['Lasagnes', 'Quiche lorraine', 'Hachis parmentier', 'Pot-au-feu'].map(
    (title, index) => aRecipe({ id: `t-${String(index)}`, title, category: 'Tendances' }),
  );
  const otherCategory = aRecipe({
    id: 'd-1',
    title: 'Mousse au chocolat',
    category: 'Desserts & Douceurs',
  });
  const similarSection = (view: Awaited<ReturnType<typeof openDetailOf>>['view']) => {
    const heading = view.getByRole('heading', { level: 3, name: 'Titres Similaires' });
    assert(heading.parentElement, 'section des titres similaires attendue');
    return within(heading.parentElement);
  };

  afterEach(() => {
    localStorage.clear();
  });

  it('affiche jusqu’à trois titres de la même catégorie, sans la recette ouverte, dans l’ordre du catalogue', async () => {
    const { view } = await openDetailOf(false, [], [otherCategory, ...sameCategory]);

    const cards = similarSection(view).getAllByRole('link');
    expect(
      cards.map((card) => within(card).getByRole('heading', { level: 5 }).textContent.trim()),
    ).toEqual(['Lasagnes', 'Quiche lorraine', 'Hachis parmentier']);
    expect(cards.map((card) => card.getAttribute('href'))).toEqual([
      '/recettes/t-0',
      '/recettes/t-1',
      '/recettes/t-2',
    ]);
  });

  it('n’affiche pas « Titres Similaires » sans autre recette de la même catégorie', async () => {
    const { view } = await openDetailOf(false, [], [otherCategory]);

    expect(view.queryAllByRole('heading', { name: 'Titres Similaires' })).toEqual([]);
  });

  it.each([
    [
      'un clic',
      async (card: HTMLElement) => {
        await userEvent.click(card);
      },
    ],
    [
      'Entrée',
      async (card: HTMLElement) => {
        card.focus();
        await userEvent.keyboard('{Enter}');
      },
    ],
  ] as const)('ouvre la fiche d’un titre similaire par %s', async (_way, activate) => {
    const { view } = await openDetailOf(false, [], sameCategory);
    const [first] = similarSection(view).getAllByRole('link');
    assert(first, 'un titre similaire attendu');

    await activate(first);

    await vi.waitFor(() => {
      TestBed.tick();
      expect(
        view.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent.trim()),
      ).toEqual(['Lasagnes']);
    });
  });
  it('laisse le navigateur ouvrir un titre similaire dans un nouvel onglet sur Ctrl+clic', async () => {
    const { view } = await openDetailOf(false, [], sameCategory);
    const [first] = similarSection(view).getAllByRole('link');
    assert(first, 'un titre similaire attendu');
    const leftToBrowser: boolean[] = [];
    const recordThenStayHere = (event: Event) => {
      leftToBrowser.push(!event.defaultPrevented);
      event.preventDefault();
    };
    document.addEventListener('click', recordThenStayHere);
    const user = userEvent.setup();

    try {
      await user.keyboard('{Control>}');
      await user.click(first);
      await user.keyboard('{/Control}');
      TestBed.tick();
    } finally {
      document.removeEventListener('click', recordThenStayHere);
    }

    expect(leftToBrowser).toEqual([true]);
    expect(TestBed.inject(RecipeService).selectedRecipe()?.title).toBe('Gratin de la maison');
  });
});

describe('RecipeDetailModalComponent — badge de visibilité', () => {
  const GALETTE = aGroupRecipe(FAMILLE_MARTIN, {
    id: 'r-1',
    title: 'Galette des rois',
    canEdit: false,
  });

  const ficheRoot = (fixture: { nativeElement: unknown }) => fixture.nativeElement as HTMLElement;

  afterEach(() => {
    localStorage.clear();
  });

  it('affiche sous le titre le badge « Groupe Famille Martin » d’une recette de groupe', async () => {
    const { view, fixture } = await openFicheOf(GALETTE);

    const badges = visibilityBadgesIn(ficheRoot(fixture));

    expect(badges.map(visibilityBadgeParts)).toEqual([
      {
        shown: 'Groupe Famille Martin',
        spoken: 'Groupe Famille Martin',
        icons: ['users-three'],
        iconsHidden: true,
      },
    ]);
    expect(badges.map(visibilityBadgeTitle)).toEqual(['Groupe Famille Martin']);
    const [badge] = badges;
    assert(badge, 'un badge attendu');
    const title = view.getByRole('heading', { level: 2, name: 'Galette des rois' });
    expect(title.compareDocumentPosition(badge) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it('affiche à son autrice le badge « Privée » d’une recette privée', async () => {
    const { fixture } = await openFicheOf(
      aPrivateRecipe({ id: 'r-1', title: 'Carnet de mamie', canEdit: true }),
    );

    expect(visibilityBadgesIn(ficheRoot(fixture)).map(visibilityBadgeParts)).toEqual([
      { shown: 'Privée', spoken: 'Privée', icons: ['lock'], iconsHidden: true },
    ]);
  });

  it('n’affiche aucun badge de visibilité sur une recette publique', async () => {
    const { fixture } = await openDetailOf(true);

    expect(visibilityLabelsIn(ficheRoot(fixture))).toEqual([]);
  });

  it('affiche ensemble le bandeau « Masqué » et le badge du groupe d’une recette de groupe masquée', async () => {
    const { view, fixture } = await openFicheOf(
      aGroupRecipe(FAMILLE_MARTIN, {
        id: 'r-1',
        title: 'Galette des rois',
        canEdit: true,
        hiddenAt: '2026-11-13T09:30:00.000Z',
      }),
    );

    const notes = view.getAllByRole('note');
    expect(notes).toHaveLength(1);
    const [note] = notes;
    assert(note, 'un bandeau attendu');
    expect(within(note).getByText(HIDDEN_NOTICE)).toBeTruthy();
    expect(visibilityLabelsIn(ficheRoot(fixture))).toEqual(['Groupe Famille Martin']);
  });

  it('ne présente aucune violation WCAG 2.2 AA détectable par axe avec le badge du groupe', async () => {
    const { fixture } = await openFicheOf(GALETTE);

    const results = await axe.run(ficheRoot(fixture), AXE_OPTIONS);

    expect(visibilityLabelsIn(ficheRoot(fixture))).toEqual(['Groupe Famille Martin']);
    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});

const ficheOf = (fixture: { nativeElement: unknown }): HTMLElement => {
  const fiche = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
    'app-recipe-detail-modal',
  );
  assert(fiche, 'fiche attendue');
  return fiche;
};

/** Score de la recette ouverte, sans celui de ses titres similaires. */
const spokenScoresOf = (fixture: { nativeElement: unknown }): string[] =>
  ratingBadgesIn(ficheOf(fixture))
    .filter((badge) => badge.closest('app-similar-recipes') === null)
    .map((badge) => ratingBadgeParts(badge).spoken);

const SIMILAR = [
  aRatedRecipe(80, 5, { id: 't-1', title: 'Lasagnes' }),
  aRecipe({ id: 't-2', title: 'Quiche lorraine' }),
  aRatedRecipe(0, 6, { id: 't-3', title: 'Hachis parmentier' }),
];

describe('RecipeDetailModalComponent — score « Recommandé »', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('affiche dans la fiche le score servi d’une recette qui a assez de votes, et lui seul', async () => {
    const { fixture } = await openFicheOf(
      aRatedRecipe(80, 5, { id: 'r-1', title: 'Gratin de la maison' }),
      { tally: aTally({ up: 4, down: 1, rating: { kind: 'rated', percent: 80, votes: 5 } }) },
    );

    expect(scoreIn(ficheOf(fixture))).toEqual({
      badges: [{ shown: '80% Recommandé', spoken: '80% Recommandé', readable: true }],
      percentages: ['80%'],
    });
  });

  it('affiche « Nouveau » sans aucun pourcentage dans la fiche d’une recette sans assez de votes', async () => {
    const { fixture } = await openDetailOf(false);

    expect(scoreIn(ficheOf(fixture))).toEqual({
      badges: [{ shown: 'Nouveau', spoken: 'Nouveau, pas encore assez de votes', readable: true }],
      percentages: [],
    });
  });

  it('ne présente aucune violation WCAG 2.2 AA détectable par axe avec le score dans la fiche et ses titres similaires', async () => {
    const { fixture } = await openFicheOf(
      aRatedRecipe(80, 5, { id: 'r-1', title: 'Gratin de la maison' }),
      { otherRecipes: SIMILAR },
    );

    const results = await axe.run(ficheOf(fixture), AXE_OPTIONS);

    expect(ratingBadgesIn(ficheOf(fixture)).map((badge) => ratingBadgeParts(badge).spoken)).toEqual(
      ['80% Recommandé', '80% Recommandé', 'Nouveau, pas encore assez de votes', '0% Recommandé'],
    );
    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});

describe('RecipeDetailModalComponent — score « Recommandé » des titres similaires', () => {
  const similarCards = (view: Awaited<ReturnType<typeof openDetailOf>>['view']) => {
    const heading = view.getByRole('heading', { level: 3, name: 'Titres Similaires' });
    assert(heading.parentElement, 'section des titres similaires attendue');
    return within(heading.parentElement).getAllByRole('link');
  };

  afterEach(() => {
    localStorage.clear();
  });

  it('montre sur chaque titre similaire le score servi, « Nouveau » sans pourcentage sous le seuil', async () => {
    const { view } = await openDetailOf(false, [], SIMILAR);

    expect(similarCards(view).map(scoreIn)).toEqual([
      {
        badges: [{ shown: '80% Recommandé', spoken: '80% Recommandé', readable: true }],
        percentages: ['80%'],
      },
      {
        badges: [
          { shown: 'Nouveau', spoken: 'Nouveau, pas encore assez de votes', readable: true },
        ],
        percentages: [],
      },
      {
        badges: [{ shown: '0% Recommandé', spoken: '0% Recommandé', readable: true }],
        percentages: ['0%'],
      },
    ]);
  });

  it('fait entendre le score dans le nom de chaque titre similaire, après son titre', async () => {
    const { view } = await openDetailOf(false, [], SIMILAR);

    const names = [
      /Lasagnes 80% Recommandé/,
      /Quiche lorraine Nouveau, pas encore assez de votes/,
      /Hachis parmentier 0% Recommandé/,
    ];
    expect(names.map((name) => view.queryAllByRole('link', { name }))).toEqual(
      similarCards(view).map((card) => [card]),
    );
  });

  it('fait entendre dans la fiche ouverte depuis un titre similaire le même score que sur ce titre', async () => {
    const { view, httpMock, fixture } = await openDetailOf(false, [], SIMILAR);
    const [lasagnes] = similarCards(view);
    assert(lasagnes, 'un titre similaire attendu');
    const onCard = ratingBadgesIn(lasagnes).map((badge) => ratingBadgeParts(badge).spoken);

    await userEvent.click(lasagnes);
    await vi.waitFor(() => {
      TestBed.tick();
      expect(
        view.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent.trim()),
      ).toEqual(['Lasagnes']);
    });
    await answerVotes(
      httpMock,
      aTally({ up: 4, down: 1, rating: { kind: 'rated', percent: 80, votes: 5 } }),
    );
    await answerComments(httpMock);
    await fixture.whenStable();
    const inFiche = spokenScoresOf(fixture);

    expect({ onCard, inFiche }).toEqual({
      onCard: ['80% Recommandé'],
      inFiche: ['80% Recommandé'],
    });
  });
});

describe('RecipeDetailModalComponent — score « Recommandé » après un vote', () => {
  const LIKE = /^J’aime \d+$/;
  const DISLIKE = /^Je n’aime pas \d+$/;
  const NEW = 'Nouveau, pas encore assez de votes';
  const GRATIN = aRecipe({ id: 'r-1', title: 'Gratin de la maison' });
  const RATED_GRATIN = aRatedRecipe(80, 5, { id: 'r-1', title: 'Gratin de la maison' });
  const LASAGNES = aRatedRecipe(100, 6, { id: 't-1', title: 'Lasagnes' });
  const rated = (percent: number, votes: number) => ({ kind: 'rated', percent, votes }) as const;
  const serverDown = refuse(500, { type: 'about:blank', title: 'Erreur interne', status: 500 });

  const openVotable = async (recipe: Recipe, options: FicheOptions) => {
    const fiche = await openFicheOf(recipe, { otherRecipes: [LASAGNES], ...options });
    const { view, httpMock, fixture } = fiche;
    const press = async (thumb: RegExp) => {
      await userEvent.click(view.getByRole('button', { name: thumb }));
    };
    const nextWrite = (match: ReturnType<typeof castVote>) =>
      vi.waitFor(() => {
        TestBed.tick();
        return httpMock.expectOne(match);
      });
    const announced = async (text: string) => {
      await vi.waitFor(() => {
        TestBed.tick();
        expect(view.getByText(text)).toBeTruthy();
      });
      await fixture.whenStable();
    };
    const thumbNames = () =>
      [LIKE, DISLIKE].map((name) => textOf(view.getByRole('button', { name })));
    const catalogue = () => TestBed.inject(RecipeService).recipes();
    const notices = () => shownNotices(TestBed.inject(NotificationStore));
    return { ...fiche, press, nextWrite, announced, thumbNames, catalogue, notices };
  };

  afterEach(() => {
    localStorage.clear();
  });

  it.each([
    {
      change: 'de « Nouveau » à 80 % quand le vote est le cinquième',
      recipe: GRATIN,
      tally: aTally({ up: 3, down: 1 }),
      thumb: LIKE,
      write: castVote('r-1'),
      optimistic: ['J’aime 4', 'Je n’aime pas 1'],
      served: aTally({ up: 4, down: 1, mine: 1, rating: rated(80, 5) }),
      status: 'Vous aimez cette recette.',
      before: NEW,
      after: '80% Recommandé',
    },
    {
      change: 'de 80 % à « Nouveau » quand le retrait ne laisse que quatre votes',
      recipe: RATED_GRATIN,
      tally: aTally({ up: 4, down: 1, mine: 1, rating: rated(80, 5) }),
      thumb: LIKE,
      write: retractVote('r-1'),
      optimistic: ['J’aime 3', 'Je n’aime pas 1'],
      served: aTally({ up: 3, down: 1 }),
      status: 'Vote retiré.',
      before: '80% Recommandé',
      after: NEW,
    },
    {
      change: 'de 80 % à 60 % quand le membre change d’avis',
      recipe: RATED_GRATIN,
      tally: aTally({ up: 4, down: 1, mine: 1, rating: rated(80, 5) }),
      thumb: DISLIKE,
      write: castVote('r-1'),
      optimistic: ['J’aime 3', 'Je n’aime pas 2'],
      served: aTally({ up: 3, down: 2, mine: -1, rating: rated(60, 5) }),
      status: 'Vous n’aimez pas cette recette.',
      before: '80% Recommandé',
      after: '60% Recommandé',
    },
    {
      change: 'au score servi, d’autres votes étant arrivés entre-temps',
      recipe: GRATIN,
      tally: aTally({ up: 3, down: 1 }),
      thumb: LIKE,
      write: castVote('r-1'),
      optimistic: ['J’aime 4', 'Je n’aime pas 1'],
      served: aTally({ up: 7, down: 1, mine: 1, rating: rated(88, 8) }),
      status: 'Vous aimez cette recette.',
      before: NEW,
      after: '88% Recommandé',
    },
  ])(
    'fait passer la fiche et le catalogue $change, à la réponse du serveur seulement',
    async ({ recipe, tally, thumb, write, optimistic, served, status, before, after }) => {
      const { httpMock, fixture, press, nextWrite, announced, thumbNames, catalogue } =
        await openVotable(recipe, { tally });

      await press(thumb);
      const pendingWrite = await nextWrite(write);
      TestBed.tick();
      const pending = { thumbs: thumbNames(), fiche: spokenScoresOf(fixture), list: catalogue() };
      pendingWrite.flush(served);
      await announced(status);

      expect(pending).toEqual({ thumbs: optimistic, fiche: [before], list: [recipe, LASAGNES] });
      expect({ fiche: spokenScoresOf(fixture), list: catalogue() }).toEqual({
        fiche: [after],
        list: [{ ...recipe, rating: served.rating }, LASAGNES],
      });
      httpMock.verify();
    },
  );

  it('met la fiche à jour même quand le catalogue est indisponible, sans annoncer d’échec', async () => {
    const { fixture, press, nextWrite, announced, thumbNames, notices } = await openVotable(
      GRATIN,
      { tally: aTally({ up: 3, down: 1 }), answerCatalogue: serverDown },
    );

    await press(LIKE);
    (await nextWrite(castVote('r-1'))).flush(
      aTally({ up: 4, down: 1, mine: 1, rating: rated(80, 5) }),
    );
    await announced('Vous aimez cette recette.');

    expect(spokenScoresOf(fixture)).toEqual(['80% Recommandé']);
    expect(thumbNames()).toEqual(['J’aime 4', 'Je n’aime pas 1']);
    expect(notices()).toEqual([]);
    expect(TestBed.inject(RecipeService).catalogueUnavailable()).toBe(true);
  });

  it('met le catalogue à jour sans rouvrir la fiche fermée avant la réponse', async () => {
    const { view, fixture, press, nextWrite, catalogue } = await openVotable(GRATIN, {
      tally: aTally({ up: 3, down: 1 }),
    });
    await press(LIKE);
    const pendingWrite = await nextWrite(castVote('r-1'));

    await userEvent.click(view.getByRole('button', { name: 'Fermer' }));
    pendingWrite.flush(aTally({ up: 4, down: 1, mine: 1, rating: rated(80, 5) }));
    await vi.waitFor(() => {
      expect(catalogue()).toEqual([{ ...GRATIN, rating: rated(80, 5) }, LASAGNES]);
    });
    await fixture.whenStable();

    expect(view.queryAllByRole('heading', { level: 2 })).toEqual([]);
  });

  it('garde le score de la fiche et du catalogue quand le vote échoue', async () => {
    const { fixture, press, nextWrite, thumbNames, catalogue, notices } = await openVotable(
      RATED_GRATIN,
      { tally: aTally({ up: 4, down: 1, mine: 1, rating: rated(80, 5) }) },
    );

    await press(LIKE);
    serverDown(await nextWrite(retractVote('r-1')));
    await vi.waitFor(() => {
      expect(notices()).toHaveLength(1);
    });
    await fixture.whenStable();

    expect(thumbNames()).toEqual(['J’aime 4', 'Je n’aime pas 1']);
    expect(spokenScoresOf(fixture)).toEqual(['80% Recommandé']);
    expect(catalogue()).toEqual([RATED_GRATIN, LASAGNES]);
  });

  it('ne change pas le score à la simple lecture des votes à l’ouverture', async () => {
    const { fixture, thumbNames, catalogue } = await openVotable(GRATIN, {
      tally: aTally({ up: 4, down: 1, rating: rated(80, 5) }),
    });

    expect(thumbNames()).toEqual(['J’aime 4', 'Je n’aime pas 1']);
    expect(spokenScoresOf(fixture)).toEqual([NEW]);
    expect(catalogue()).toEqual([GRATIN, LASAGNES]);
  });

  it('donne le score du vote à la recette votée dans le catalogue, pas à celle ouverte entre-temps', async () => {
    const { view, httpMock, fixture, press, nextWrite, thumbNames, catalogue } = await openVotable(
      GRATIN,
      { tally: aTally({ up: 3, down: 1 }) },
    );
    await press(LIKE);
    const pendingWrite = await nextWrite(castVote('r-1'));

    await userEvent.click(view.getByRole('link', { name: /Lasagnes/ }));
    (
      await vi.waitFor(() => {
        TestBed.tick();
        return httpMock.expectOne(isVotesRead);
      })
    ).flush(aTally({ up: 6, down: 0, rating: rated(100, 6) }));
    await answerComments(httpMock);
    pendingWrite.flush(aTally({ up: 4, down: 1, mine: 1, rating: rated(80, 5) }));
    await fixture.whenStable();
    // Un nouveau vote n'est accepté qu'une fois la réponse précédente traitée.
    await press(LIKE);
    await nextWrite(castVote('t-1'));

    expect(view.getByRole('heading', { level: 2, name: 'Lasagnes' })).toBeTruthy();
    expect(thumbNames()).toEqual(['J’aime 7', 'Je n’aime pas 0']);
    expect(spokenScoresOf(fixture)).toEqual(['100% Recommandé']);
    expect(catalogue()).toEqual([{ ...GRATIN, rating: rated(80, 5) }, LASAGNES]);
  });
});

describe('RecipeDetailModalComponent — fiche modale au clavier et au lecteur d’écran', () => {
  const TITLE = 'Gratin de la maison';
  const focused = (): Element | null => document.activeElement;

  it('s’annonce comme une boîte de dialogue modale nommée par la recette', async () => {
    const { view } = await openDetailOf(false);

    const fiche = view.getByRole('dialog', { name: TITLE });

    expect(fiche.getAttribute('aria-modal')).toBe('true');
  });

  it('place le focus sur le titre de la recette à l’ouverture', async () => {
    const { view } = await openDetailOf(false);

    expect(focused()).toBe(view.getByRole('heading', { level: 2, name: TITLE }));
  });

  it('garde Tab et Maj+Tab dans la fiche, en bouclant d’un bout à l’autre', async () => {
    const { view } = await openDetailOf(false);
    const controls = within(view.getByRole('dialog', { name: TITLE }))
      .getAllByRole('button')
      .filter((button) => !button.hasAttribute('disabled'));
    const first = controls.at(0);
    const last = controls.at(-1);
    assert(first && last && first !== last, 'au moins deux boutons attendus dans la fiche');

    last.focus();
    await userEvent.tab();
    expect(focused()).toBe(first);

    await userEvent.tab({ shift: true });
    expect(focused()).toBe(last);
  });

  it('rend le focus à l’élément qui a ouvert la fiche quand elle se ferme', async () => {
    const { view, fixture, httpMock } = await openDetailOf(false);
    await userEvent.click(view.getByRole('button', { name: 'Fermer' }));
    await fixture.whenStable();
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();

    TestBed.inject(RecipeService).openRecipeDetail(aRecipe({ id: 'r-1', title: TITLE }));
    (
      await vi.waitFor(() => {
        TestBed.tick();
        return httpMock.expectOne(isVotesRead);
      })
    ).flush(aTally());
    await answerComments(httpMock);
    await fixture.whenStable();
    expect(focused()).toBe(view.getByRole('heading', { level: 2, name: TITLE }));
    await userEvent.click(view.getByRole('button', { name: 'Fermer' }));
    await fixture.whenStable();

    expect(focused()).toBe(opener);
    opener.remove();
  });
});

describe('RecipeDetailModalComponent — ajuster les convives', () => {
  const lentilCurry = aRecipe({
    id: 'r-curry',
    title: 'Curry de lentilles',
    servings: 4,
    ingredients: [{ name: 'Eau', amount: '60 cl' }],
    steps: [{ order: 1, instruction: "Ajouter 60 cl d'eau et cuire 15 min à 200 °C." }],
  });
  const stepTexts = (view: Awaited<ReturnType<typeof openFicheOf>>['view']) =>
    view.getAllByText(/cuire 15 min/).map((step) => step.textContent.trim());

  afterEach(() => {
    localStorage.clear();
  });

  it('ajuste la quantité citée dans une étape, sans toucher à la durée ni à la température', async () => {
    const { view, fixture } = await openFicheOf(lentilCurry);

    for (let added = 0; added < 4; added += 1) {
      await userEvent.click(view.getByRole('button', { name: 'Ajouter un convive' }));
    }
    await fixture.whenStable();

    expect(view.getByText('8 personnes')).toBeTruthy();
    expect(stepTexts(view)).toEqual(["Ajouter 120 cl d'eau et cuire 15 min à 200 °C."]);
    expect(view.getByText('120 cl')).toBeTruthy();
  });

  it('réduit la quantité citée dans une étape quand on retire des convives', async () => {
    const { view, fixture } = await openFicheOf(lentilCurry);

    await userEvent.click(view.getByRole('button', { name: 'Retirer un convive' }));
    await userEvent.click(view.getByRole('button', { name: 'Retirer un convive' }));
    await fixture.whenStable();

    expect(stepTexts(view)).toEqual(["Ajouter 30 cl d'eau et cuire 15 min à 200 °C."]);
  });

  it('lance le mode cuisine pour le nombre de convives choisi', async () => {
    const { view } = await openFicheOf(lentilCurry);
    await userEvent.click(view.getByRole('button', { name: 'Ajouter un convive' }));
    await userEvent.click(view.getByRole('button', { name: 'Ajouter un convive' }));

    await userEvent.click(view.getByRole('button', { name: 'Cuisiner en direct' }));

    const recipes = TestBed.inject(RecipeService);
    expect(recipes.cookingModeRecipe()?.id).toBe('r-curry');
    expect(recipes.cookingModeServings()).toBe(6);
  });

  it('accorde « personne » au singulier pour un seul convive', async () => {
    const forTwo = aRecipe({ id: 'r-deux', title: 'Velouté pour deux', servings: 2 });
    const { view, fixture } = await openFicheOf(forTwo);

    await userEvent.click(view.getByRole('button', { name: 'Retirer un convive' }));
    await fixture.whenStable();

    expect(view.getByText('1 personne')).toBeTruthy();
    expect(view.getByText(/s’ajustent automatiquement pour 1 personne\./)).toBeTruthy();
  });

  it('masque la fiche pendant la cuisson sans quitter la recette', async () => {
    const { view, fixture } = await openFicheOf(lentilCurry);

    await userEvent.click(view.getByRole('button', { name: 'Cuisiner en direct' }));
    await fixture.whenStable();

    expect(TestBed.inject(RecipeService).selectedRecipe()?.id).toBe('r-curry');
    expect(view.getByRole('dialog', { name: 'Curry de lentilles' })).toBeTruthy();
    expect(view.queryByRole('button', { name: 'Cuisiner en direct' })).toBeNull();
  });

  it.each([
    [
      '« Quitter le lecteur »',
      () => userEvent.click(screen.getByRole('button', { name: '✕ Quitter le lecteur' })),
    ],
    ['Échap', () => userEvent.keyboard('{Escape}')],
  ])(
    'rend la fiche avec ses convives et le focus sur « Cuisiner en direct » en quittant par %s',
    async (_way, leave) => {
      const { view, fixture } = await openFicheOf(lentilCurry);
      await userEvent.click(view.getByRole('button', { name: 'Ajouter un convive' }));
      await userEvent.click(view.getByRole('button', { name: 'Ajouter un convive' }));
      await userEvent.click(view.getByRole('button', { name: 'Cuisiner en direct' }));
      await fixture.whenStable();

      await leave();
      await fixture.whenStable();

      expect(TestBed.inject(RecipeService).cookingModeRecipe()).toBeNull();
      expect(view.getByText('6 personnes')).toBeTruthy();
      expect(document.activeElement).toBe(view.getByRole('button', { name: 'Cuisiner en direct' }));
    },
  );

  it('repart du nombre de convives de la recette ouverte ensuite', async () => {
    const forTwo = aRecipe({ id: 'r-deux', title: 'Velouté pour deux', servings: 2 });
    const { view, fixture, httpMock } = await openFicheOf(lentilCurry, { otherRecipes: [forTwo] });
    await userEvent.click(view.getByRole('button', { name: 'Ajouter un convive' }));

    TestBed.inject(RecipeService).openRecipeDetail(forTwo);
    const votesRead = await vi.waitFor(() => {
      TestBed.tick();
      return httpMock.expectOne(isVotesRead);
    });
    votesRead.flush(aTally());
    await answerComments(httpMock);
    await fixture.whenStable();

    expect(view.getByRole('heading', { level: 2, name: 'Velouté pour deux' })).toBeTruthy();
    expect(view.getByText('2 personnes')).toBeTruthy();
  });
});
