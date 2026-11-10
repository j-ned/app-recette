import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { render, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { FavoriteToggle } from './favorite-toggle';
import { FavoritesGateway } from '../domain/favorites.gateway';
import { HttpFavoritesGateway } from '../infra/http-favorites.gateway';
import {
  ACCOUNT_FAVORITES,
  LOCAL_FAVORITES_KEY,
  addFavorite,
  favoriteButtonName,
  removeFavorite,
} from '../testing/favorites-http';
import { AuthGateway } from '../../auth/domain/auth.gateway';
import { HttpAuthGateway } from '../../auth/infra/http-auth.gateway';
import { sessionExpiredInterceptor } from '../../auth/infra/session-expired.interceptor';
import { GET_SESSION, answerSession } from '../../auth/testing/auth-page.harness';
import { aSessionBody } from '../../auth/testing/session-body.builder';
import { aRecipe } from '../../recipes/testing/recipe.builder';
import { NotificationStore } from '../../../core/notifications/notification-store';
import { shownNotices } from '../../../core/notifications/testing/shown-notices';

const TATIN = aRecipe({ id: 'tatin', title: 'Tarte Tatin' });
const NO_CONTENT = { status: 204, statusText: 'No Content' };
const ADDED = { kind: 'success', text: 'Recette « Tarte Tatin » ajoutée à Ma liste.' } as const;
const REMOVED = { kind: 'success', text: 'Recette « Tarte Tatin » retirée de Ma liste.' } as const;

@Component({
  imports: [FavoriteToggle],
  template: `<button type="button" [appFavoriteToggle]="recipe">
    <span aria-hidden="true">+</span>
  </button>`,
})
class FavoriteButtonHost {
  protected readonly recipe = TATIN;
}

const mountButton = async () => {
  const { fixture } = await render(FavoriteButtonHost, {
    providers: [
      provideHttpClient(withInterceptors([sessionExpiredInterceptor])),
      provideHttpClientTesting(),
      { provide: AuthGateway, useClass: HttpAuthGateway },
      { provide: FavoritesGateway, useClass: HttpFavoritesGateway },
    ],
  });
  const httpMock = TestBed.inject(HttpTestingController);
  const view = within(fixture.nativeElement as HTMLElement);
  const notices = () => shownNotices(TestBed.inject(NotificationStore));
  const click = async (): Promise<void> => {
    await userEvent.click(view.getByRole('button', { name: favoriteButtonName('Tarte Tatin') }));
    await fixture.whenStable();
  };
  const nextRequest = (match: { readonly method: string; readonly url: string }) =>
    vi.waitFor(() => {
      TestBed.tick();
      return httpMock.expectOne(match);
    });
  return { fixture, httpMock, notices, click, nextRequest };
};

const asVisitor = async () => {
  const button = await mountButton();
  await answerSession(button.httpMock, null);
  await button.fixture.whenStable();
  return button;
};

const asMember = async (accountIds: readonly string[]) => {
  const button = await mountButton();
  await answerSession(button.httpMock, aSessionBody());
  (await button.nextRequest(ACCOUNT_FAVORITES)).flush({ recipeIds: accountIds });
  await button.fixture.whenStable();
  return button;
};

describe('FavoriteToggle — annonce de la bascule', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('annonce l’ajout à Ma liste d’un visiteur avec le titre de la recette', async () => {
    const { click, notices } = await asVisitor();

    await click();

    expect(notices()).toEqual([ADDED]);
  });

  it('annonce le retrait de Ma liste d’un visiteur avec le titre de la recette', async () => {
    localStorage.setItem(LOCAL_FAVORITES_KEY, JSON.stringify(['tatin']));
    const { click, notices } = await asVisitor();

    await click();

    expect(notices()).toEqual([REMOVED]);
  });

  it('n’annonce l’ajout d’un membre qu’une fois acquitté par le serveur', async () => {
    const { click, notices, nextRequest, fixture } = await asMember([]);

    await click();
    const put = await nextRequest(addFavorite('tatin'));
    const beforeAnswer = notices();
    put.flush(null, NO_CONTENT);
    await vi.waitFor(() => {
      expect(notices()).toEqual([ADDED]);
    });
    await fixture.whenStable();

    expect(beforeAnswer).toEqual([]);
    expect(notices()).toEqual([ADDED]);
  });

  it('annonce le retrait d’un membre une fois acquitté par le serveur', async () => {
    const { click, notices, nextRequest } = await asMember(['tatin']);

    await click();
    (await nextRequest(removeFavorite('tatin'))).flush(null, NO_CONTENT);

    await vi.waitFor(() => {
      expect(notices()).toEqual([REMOVED]);
    });
  });

  it('ne laisse que l’échec quand le serveur refuse l’ajout d’un membre', async () => {
    const { click, notices, nextRequest, fixture } = await asMember([]);

    await click();
    (await nextRequest(addFavorite('tatin'))).flush(
      { type: 'about:blank', title: 'Erreur interne', status: 500 },
      { status: 500, statusText: 'Erreur' },
    );
    await vi.waitFor(() => {
      expect(notices()).not.toEqual([]);
    });
    await fixture.whenStable();

    expect(notices()).toEqual([
      { kind: 'error', text: 'Le service est indisponible. Réessayez plus tard.' },
    ]);
  });

  it('n’annonce rien quand la bascule est ignorée faute de lecteur connu', async () => {
    const { click, notices, httpMock, fixture } = await mountButton();

    await click();
    httpMock.expectOne(GET_SESSION);
    await fixture.whenStable();

    expect(notices()).toEqual([]);
    expect(localStorage.getItem(LOCAL_FAVORITES_KEY)).toBeNull();
  });
});
