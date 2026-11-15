import { assert } from 'vitest';
import { DeferBlockBehavior, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { render, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { RecipeDetailModalComponent } from './recipe-detail-modal';
import type { Recipe } from '../../core/models/recipe.model';
import { ConfirmDialog } from '../../shared/ui/dialog/confirm-dialog';
import { ToastStack } from '../../shared/ui/toasts/toast-stack';
import { asDialog, openedAsModal } from '../../../testing/dialog-polyfill';
import { RecipeService } from '../../core/services/recipe.service';
import { RecipeGateway } from '../../features/recipes/domain/gateways/recipe.gateway';
import { HttpRecipeGateway } from '../../features/recipes/infra/http-recipe.gateway';
import { AuthGateway } from '../../features/auth/domain/auth.gateway';
import { HttpAuthGateway } from '../../features/auth/infra/http-auth.gateway';
import { answerSession } from '../../features/auth/testing/auth-page.harness';
import { aSessionBody } from '../../features/auth/testing/session-body.builder';
import {
  FAMILLE_MARTIN,
  aGroupRecipe,
  aPrivateRecipe,
  aRecipe,
} from '../../features/recipes/testing/recipe.builder';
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
  isVotesRead,
} from '../../features/recipe-feedback/testing/feedback-http';

// Les modales de la fiche, de la confirmation et des notifications sont sœurs, comme dans le shell.
const SHELL_MODALS = '<app-recipe-detail-modal /><app-confirm-dialog /><app-toast-stack />';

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
}

const openFicheOf = async (
  recipe: Recipe,
  {
    session = aSessionBody(),
    accountFavorites = [],
    otherRecipes = [],
    tally = aTally(),
  }: FicheOptions = {},
) => {
  const { fixture } = await render(SHELL_MODALS, {
    deferBlockBehavior: DeferBlockBehavior.Playthrough,
    imports: [RecipeDetailModalComponent, ConfirmDialog, ToastStack],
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
  httpMock.expectOne(LIST).flush([recipe, ...otherRecipes]);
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
  const ADMIN = aSessionBody({ id: 'user-admin', name: 'Admin', role: 'admin' });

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

    expect(
      similarSection(view)
        .getAllByRole('button')
        .map((card) => within(card).getByRole('heading', { level: 5 }).textContent.trim()),
    ).toEqual(['Lasagnes', 'Quiche lorraine', 'Hachis parmentier']);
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
    [
      'Espace',
      async (card: HTMLElement) => {
        card.focus();
        await userEvent.keyboard(' ');
      },
    ],
  ] as const)('ouvre la fiche d’un titre similaire par %s', async (_way, activate) => {
    const { view } = await openDetailOf(false, [], sameCategory);
    const [first] = similarSection(view).getAllByRole('button');
    assert(first, 'un titre similaire attendu');

    await activate(first);

    await vi.waitFor(() => {
      TestBed.tick();
      expect(
        view.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent.trim()),
      ).toEqual(['Lasagnes']);
    });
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
