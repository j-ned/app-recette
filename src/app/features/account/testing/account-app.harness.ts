import type { EnvironmentProviders, Provider } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { HttpRequest } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router } from '@angular/router';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import { expect, vi } from 'vitest';
import { App } from '../../../app';
import { appConfig } from '../../../app.config';
import { GET_SESSION, type Reply, answerSession } from '../../auth/testing/auth-page.harness';
import { aSessionBody, aSignInResponse } from '../../auth/testing/session-body.builder';
import { answerAccountFavorites } from '../../favorites/testing/favorites-http';
import { aGroupRecipePage, isAnyGroupRecipesRead } from '../../groups/testing/groups-http';
import { aHiddenContentPage, isHiddenContentRead } from '../../moderation/testing/moderation-http';
import { AVAILABILITY } from '../../uploads/testing/upload-http';
import { anUnreadCount, isUnreadMessagesRead } from '../../messages/testing/messages-http';
import {
  aCommentPage,
  aTally,
  isCommentsRead,
  isVotesRead,
} from '../../recipe-feedback/testing/feedback-http';

export const UPDATE_USER = { method: 'POST', url: '/api/auth/update-user' };
export const CHANGE_EMAIL = { method: 'POST', url: '/api/auth/change-email' };
const SIGN_IN = { method: 'POST', url: '/api/auth/sign-in/email' };
const LIST = { method: 'GET', url: '/api/recipes' };
const GROUPS = { method: 'GET', url: '/api/groups' };
const STUDIO_PATH = '/recettes/nouvelle';

export type RequestMatch =
  { readonly method: string; readonly url: string } | ((req: HttpRequest<unknown>) => boolean);

export interface ExpectedRequest {
  readonly request: RequestMatch;
  readonly reply: Reply;
}

// Une requête en vol retient la stabilité de l'application : on y répond avant d'attendre whenStable.
export async function openAccountApp(
  url: string,
  sessionBody: object | null = aSessionBody(),
  onArrival: readonly ExpectedRequest[] = [],
  providers: readonly (Provider | EnvironmentProviders)[] = [],
) {
  const app = await startAccountApp(url, sessionBody, providers);
  for (const expected of onArrival) await app.answer(expected);
  await app.settle();
  return app;
}

// Navigue sans attendre la stabilité : les requêtes d'arrivée restent en vol.
export async function startAccountApp(
  url: string,
  sessionBody: object | null = aSessionBody(),
  providers: readonly (Provider | EnvironmentProviders)[] = [],
) {
  TestBed.configureTestingModule({
    providers: [...appConfig.providers, provideHttpClientTesting(), ...providers],
  });
  const fixture = TestBed.createComponent(App);
  const httpMock = TestBed.inject(HttpTestingController);
  const router = TestBed.inject(Router);
  const root = fixture.nativeElement as HTMLElement;
  const view = within(root);

  const answerBackground = async (): Promise<void> => {
    TestBed.tick();
    for (const req of httpMock.match(LIST)) req.flush([]);
    for (const req of httpMock.match(AVAILABILITY)) req.flush({ enabled: false });
    // La fenêtre d'ajout lit les groupes de la personne : sans réponse du test, elle n'en a aucun.
    if (router.url.startsWith(STUDIO_PATH)) for (const req of httpMock.match(GROUPS)) req.flush([]);
    // La page d'un groupe lit ses recettes : sans réponse du test, le groupe n'en partage aucune.
    for (const req of httpMock.match(isAnyGroupRecipesRead)) req.flush(aGroupRecipePage());
    for (const req of httpMock.match(isVotesRead)) req.flush(aTally());
    for (const req of httpMock.match(isCommentsRead)) req.flush(aCommentPage());
    for (const req of httpMock.match(isHiddenContentRead)) req.flush(aHiddenContentPage([]));
    // Le menu d'une session connectée lit les messages non lus : sans réponse du test, aucun.
    for (const req of httpMock.match(isUnreadMessagesRead)) req.flush(anUnreadCount());
    await answerAccountFavorites(httpMock);
  };
  // Un bloc différé émet ses lectures une fois chargé : on continue d'y répondre jusqu'à la stabilité.
  const settle = async (): Promise<void> => {
    await answerBackground();
    await answerBackground();
    let stable = false;
    const stability = fixture.whenStable().then(() => {
      stable = true;
    });
    await vi.waitFor(
      async () => {
        if (stable) return;
        await answerBackground();
        throw new Error('application pas encore stable');
      },
      { timeout: 4000 },
    );
    await stability;
  };

  const pending = (request: RequestMatch) =>
    vi.waitFor(() => {
      TestBed.tick();
      return httpMock.expectOne(request);
    });
  const answer = async ({ request, reply }: ExpectedRequest): Promise<void> => {
    reply(await pending(request));
  };
  const respond = async (...inOrder: readonly ExpectedRequest[]): Promise<void> => {
    for (const expected of inOrder) await answer(expected);
    await settle();
  };

  await answerSession(httpMock, sessionBody);
  const navigation = await router.navigateByUrl(url).then(
    () => 'arrivé',
    (error: unknown) => error,
  );

  const main = () => within(view.getByRole('main'));

  const openBlock = async (toggleName: string): Promise<void> => {
    await userEvent.click(main().getByRole('button', { name: toggleName }));
    TestBed.tick();
  };

  const signInAs = async (
    body: object = aSessionBody(),
    onArrival: readonly ExpectedRequest[] = [],
  ): Promise<void> => {
    await main().findByRole('heading', { level: 1, name: 'Connexion' });
    await userEvent.type(main().getByLabelText('Email'), 'ana@example.com');
    await userEvent.type(main().getByLabelText('Mot de passe'), 'pates-au-pistou-du-dimanche');
    await userEvent.click(main().getByRole('button', { name: 'Se connecter' }));
    httpMock.expectOne(SIGN_IN).flush(aSignInResponse());
    await fixture.whenStable();
    httpMock.expectOne(GET_SESSION).flush(body);
    await vi.waitFor(() => {
      expect(router.url).not.toMatch(/^\/connexion/);
    });
    for (const expected of onArrival) await answer(expected);
    await settle();
  };

  return {
    navigation,
    fixture,
    httpMock,
    router,
    root,
    view,
    main,
    openBlock,
    pending,
    answer,
    settle,
    respond,
    signInAs,
  };
}
