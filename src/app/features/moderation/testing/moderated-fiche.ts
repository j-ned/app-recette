import { DeferBlockBehavior, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { render, within } from '@testing-library/angular';
import { vi } from 'vitest';
import { RecipeDetailModalComponent } from '../../../components/recipe-detail-modal/recipe-detail-modal';
import type { Recipe } from '../../../core/models/recipe.model';
import type { RecipeComment } from '../../../core/models/recipe-comment.model';
import { NotificationStore } from '../../../core/notifications/notification-store';
import { shownNotices } from '../../../core/notifications/testing/shown-notices';
import { RecipeService } from '../../../core/services/recipe.service';
import { ConfirmDialog } from '../../../shared/ui/dialog/confirm-dialog';
import { ToastStack } from '../../../shared/ui/toasts/toast-stack';
import { AuthGateway } from '../../auth/domain/auth.gateway';
import { HttpAuthGateway } from '../../auth/infra/http-auth.gateway';
import { answerSession } from '../../auth/testing/auth-page.harness';
import { aSessionBody } from '../../auth/testing/session-body.builder';
import { FavoritesGateway } from '../../favorites/domain/favorites.gateway';
import { HttpFavoritesGateway } from '../../favorites/infra/http-favorites.gateway';
import { answerAccountFavorites } from '../../favorites/testing/favorites-http';
import { CommentsGateway } from '../../recipe-feedback/domain/comments.gateway';
import { VotesGateway } from '../../recipe-feedback/domain/votes.gateway';
import { HttpCommentsGateway } from '../../recipe-feedback/infra/http-comments.gateway';
import { HttpVotesGateway } from '../../recipe-feedback/infra/http-votes.gateway';
import {
  aCommentPage,
  aTally,
  isCommentsRead,
  isVotesRead,
} from '../../recipe-feedback/testing/feedback-http';
import { RecipeGateway } from '../../recipes/domain/gateways/recipe.gateway';
import { HttpRecipeGateway } from '../../recipes/infra/http-recipe.gateway';
import { LIST } from '../../recipes/testing/write-failures';

export const ADMIN = aSessionBody({
  id: 'user-admin',
  name: 'Admin',
  role: 'admin',
  twoFactorEnabled: true,
});

type Match = Parameters<HttpTestingController['expectOne']>[0];

// La fiche, la confirmation et les notifications sont sœurs, comme dans le shell.
const SHELL_MODALS = '<app-recipe-detail-modal /><app-confirm-dialog /><app-toast-stack />';

const normalized = (element: Element): string => element.textContent.replace(/\s+/g, ' ').trim();

async function renderShell(deferBlockBehavior: DeferBlockBehavior, session: object | null) {
  const { fixture } = await render(SHELL_MODALS, {
    deferBlockBehavior,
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
  return { fixture, httpMock };
}

export interface ModeratedFicheOptions {
  readonly session?: object | null;
  readonly comments?: readonly RecipeComment[];
  readonly otherRecipes?: readonly Recipe[];
}

/** Fiche ouverte, blocs différés chargés comme dans l'application. */
export async function openModeratedFiche(
  recipe: Recipe,
  { session = ADMIN, comments = [], otherRecipes = [] }: ModeratedFicheOptions = {},
) {
  const { fixture, httpMock } = await renderShell(DeferBlockBehavior.Playthrough, session);
  TestBed.tick();
  httpMock.expectOne(LIST).flush([recipe, ...otherRecipes]);
  await answerAccountFavorites(httpMock);
  await fixture.whenStable();

  const recipes = TestBed.inject(RecipeService);
  recipes.openRecipeDetail(recipe);
  const nextRequest = (match: Match) =>
    vi.waitFor(() => {
      TestBed.tick();
      return httpMock.expectOne(match);
    });
  (await nextRequest(isVotesRead)).flush(aTally());
  (await nextRequest(isCommentsRead)).flush(aCommentPage(comments));
  await fixture.whenStable();

  const view = within(fixture.nativeElement as HTMLElement);
  const settled = async () => {
    await fixture.whenStable();
    TestBed.tick();
  };
  const ficheTitle = () => view.queryByRole('heading', { level: 2, name: recipe.title });
  const catalogue = () => recipes.recipes();
  const notices = () => shownNotices(TestBed.inject(NotificationStore));
  const confirmations = () => view.queryAllByRole('alertdialog');
  const namesOf = (buttons: readonly HTMLElement[]) => buttons.map(normalized);
  const loaded = <T>(find: () => T) =>
    vi.waitFor(() => {
      TestBed.tick();
      return find();
    });
  const describedTexts = (element: HTMLElement): string[] =>
    (element.getAttribute('aria-describedby') ?? '')
      .split(/\s+/)
      .filter((id) => id !== '')
      .map((id) => {
        const target = document.getElementById(id);
        return target === null ? `#${id} absent` : normalized(target);
      });
  return {
    fixture,
    httpMock,
    view,
    nextRequest,
    settled,
    ficheTitle,
    catalogue,
    notices,
    confirmations,
    namesOf,
    loaded,
    describedTexts,
    textOf: normalized,
  };
}

/** Blocs différés laissés en attente : on compte ceux que la fiche déclare pour ce lecteur. */
export async function deferBlocksOfFiche(recipe: Recipe, session: object | null) {
  const { fixture, httpMock } = await renderShell(DeferBlockBehavior.Manual, session);
  TestBed.tick();
  httpMock.expectOne(LIST).flush([recipe]);
  await answerAccountFavorites(httpMock);
  await fixture.whenStable();

  TestBed.inject(RecipeService).openRecipeDetail(recipe);
  TestBed.tick();
  await fixture.whenStable();
  return fixture.getDeferBlocks();
}
