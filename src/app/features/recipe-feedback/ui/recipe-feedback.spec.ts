import { assert } from 'vitest';
import { Component, signal } from '@angular/core';
import {
  type ComponentFixture,
  DeferBlockBehavior,
  DeferBlockState,
  TestBed,
} from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { render, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { RecipeFeedback } from './recipe-feedback';
import { ConfirmDialog } from '../../../shared/ui/dialog/confirm-dialog';
import { asDialog } from '../../../../testing/dialog-polyfill';
import { VotesGateway } from '../domain/votes.gateway';
import { HttpVotesGateway } from '../infra/http-votes.gateway';
import { CommentsGateway } from '../domain/comments.gateway';
import { HttpCommentsGateway } from '../infra/http-comments.gateway';
import {
  aComment,
  aCommentPage,
  aTally,
  answerComments,
  castVote,
  deleteComment,
  editComment,
  isCommentsRead,
  publishComment,
  isVotesRead,
  readComments,
  readVotes,
  retractVote,
} from '../testing/feedback-http';
import type { CommentPage, RecipeComment } from '../../../core/models/recipe-comment.model';
import { Clock } from '../../../core/time/clock';
import type { VoteTally } from '../../../core/models/recipe-vote.model';
import { NotificationStore } from '../../../core/notifications/notification-store';
import { RecipeService } from '../../../core/services/recipe.service';
import { shownNotices } from '../../../core/notifications/testing/shown-notices';
import { AuthGateway } from '../../auth/domain/auth.gateway';
import { HttpAuthGateway } from '../../auth/infra/http-auth.gateway';
import { SessionStore } from '../../auth/session.store';
import {
  type Reply,
  type TestRequest,
  answerSession,
  networkFailure,
  refuse,
} from '../../auth/testing/auth-page.harness';
import { aSessionBody } from '../../auth/testing/session-body.builder';
import { FavoritesGateway } from '../../favorites/domain/favorites.gateway';
import { HttpFavoritesGateway } from '../../favorites/infra/http-favorites.gateway';
import { answerAccountFavorites } from '../../favorites/testing/favorites-http';
import { RecipeGateway } from '../../recipes/domain/gateways/recipe.gateway';
import { HttpRecipeGateway } from '../../recipes/infra/http-recipe.gateway';
import { aRecipe } from '../../recipes/testing/recipe.builder';
import { LIST, WRITE_FAILURES } from '../../recipes/testing/write-failures';
import { spriteIconsIn } from '../../../shared/ui/icon/testing/sprite-icons';
import { hiddenBadgesIn } from '../../../shared/ui/testing/hidden-badges';

const GRATIN = aRecipe({ id: 'gratin', title: 'Gratin dauphinois' });
const SOUPE = aRecipe({ id: 'soupe', title: 'Soupe au pistou' });

const THUMB = /^(J’aime|Je n’aime pas) \d+$/;
const ORIGIN = '/compte/favoris';
const NOW = Date.UTC(2026, 10, 11, 12, 0, 0);

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;

@Component({
  imports: [RecipeFeedback, ConfirmDialog],
  template: `<app-recipe-feedback [recipe]="recipe()" /><app-confirm-dialog />`,
})
class FicheHost {
  readonly recipe = signal(GRATIN);
}

type Match = Parameters<HttpTestingController['expectOne']>[0];

// Les blocs différés se chargent comme dans l'application, et non à la main comme par défaut dans Testing Library.
const mountFeedback = async (deferBlockBehavior = DeferBlockBehavior.Playthrough) => {
  const { fixture } = await render(FicheHost, {
    deferBlockBehavior,
    providers: [
      provideRouter([
        { path: 'compte/favoris', children: [] },
        { path: 'connexion', children: [] },
      ]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: AuthGateway, useClass: HttpAuthGateway },
      { provide: RecipeGateway, useClass: HttpRecipeGateway },
      { provide: FavoritesGateway, useClass: HttpFavoritesGateway },
      { provide: VotesGateway, useClass: HttpVotesGateway },
      { provide: CommentsGateway, useClass: HttpCommentsGateway },
      { provide: Clock, useValue: { now: () => NOW } },
    ],
  });
  TestBed.inject(SessionStore);
  TestBed.inject(RecipeService);
  const router = TestBed.inject(Router);
  await router.navigateByUrl(ORIGIN);
  const httpMock = TestBed.inject(HttpTestingController);
  const view = within(fixture.nativeElement as HTMLElement);

  const nextRequest = (match: Match) =>
    vi.waitFor(() => {
      TestBed.tick();
      return httpMock.expectOne(match);
    });
  const thumbs = () =>
    view.getAllByRole('button', { name: THUMB }).map((button) => ({
      name: button.textContent.replace(/\s+/g, ' ').trim(),
      pressed: button.getAttribute('aria-pressed'),
    }));
  const thumb = (name: RegExp) => view.getByRole('button', { name });
  const status = () => view.getByRole('status').textContent.trim();
  const notices = () => shownNotices(TestBed.inject(NotificationStore));
  const writes = () => httpMock.match((req) => req.method !== 'GET');
  const press = async (name: RegExp): Promise<void> => {
    await userEvent.click(thumb(name));
    TestBed.tick();
  };
  return {
    fixture,
    httpMock,
    router,
    view,
    nextRequest,
    thumbs,
    thumb,
    status,
    notices,
    writes,
    press,
  };
};

// Le catalogue et les favoris suivent la session : en vol, ils retiendraient la stabilité de la fiche.
const answerReader = async (
  httpMock: HttpTestingController,
  session: object | null,
): Promise<void> => {
  await answerSession(httpMock, session);
  TestBed.tick();
  httpMock.expectOne(LIST).flush([GRATIN, SOUPE]);
  await answerAccountFavorites(httpMock);
};

const openFiche = async (session: object | null, tally: VoteTally) => {
  const fiche = await mountFeedback();
  await answerReader(fiche.httpMock, session);
  (await fiche.nextRequest(readVotes('gratin'))).flush(tally);
  await answerComments(fiche.httpMock);
  await fiche.fixture.whenStable();
  return fiche;
};

const asMember = (tally: VoteTally) => openFiche(aSessionBody(), tally);
const asVisitor = (tally: VoteTally) => openFiche(null, tally);

const LIKE = /^J’aime/;
const DISLIKE = /^Je n’aime pas/;

describe('RecipeFeedback — compteurs des pouces', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('place les pouces dans une section nommée par son titre de niveau 3', async () => {
    const { view } = await asVisitor(aTally());

    const title = view.getByRole('heading', { level: 3 });
    const section = view.getByRole('region', { name: title.textContent.trim() });
    expect(within(section).getAllByRole('button', { name: THUMB })).toHaveLength(2);
  });

  it('ne lit les compteurs qu’une fois le lecteur connu, en une seule requête', async () => {
    const { httpMock, nextRequest } = await mountFeedback();
    TestBed.tick();
    const beforeSession = httpMock.match(isVotesRead).length;

    await answerReader(httpMock, aSessionBody());
    await nextRequest(readVotes('gratin'));

    expect(beforeSession).toBe(0);
    expect(httpMock.match(isVotesRead)).toEqual([]);
  });

  it('affiche à un visiteur les compteurs servis, sans pouce enfoncé', async () => {
    const { thumbs, view } = await asVisitor(aTally({ up: 12, down: 3 }));

    expect(thumbs()).toEqual([
      { name: 'J’aime 12', pressed: 'false' },
      { name: 'Je n’aime pas 3', pressed: 'false' },
    ]);
    expect(view.getByRole('button', { name: 'J’aime 12' })).toBe(
      view.getByRole('button', { name: LIKE }),
    );
    expect(view.getByRole('button', { name: 'Je n’aime pas 3' })).toBe(
      view.getByRole('button', { name: DISLIKE }),
    );
  });

  it.each([
    { mine: 1 as const, pressed: ['true', 'false'], icons: ['thumbs-up-fill', 'thumbs-down'] },
    { mine: -1 as const, pressed: ['false', 'true'], icons: ['thumbs-up', 'thumbs-down-fill'] },
    { mine: null, pressed: ['false', 'false'], icons: ['thumbs-up', 'thumbs-down'] },
  ])('enfonce et remplit le pouce du vote du membre ($mine)', async ({ mine, pressed, icons }) => {
    const { thumbs, thumb } = await asMember(aTally({ up: 4, down: 2, mine }));

    expect(thumbs().map((t) => t.pressed)).toEqual(pressed);
    expect([...spriteIconsIn(thumb(LIKE)), ...spriteIconsIn(thumb(DISLIKE))]).toEqual(icons);
  });
});

describe('RecipeFeedback — vote d’un membre', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('lève le pouce aussitôt, avant la réponse du serveur, sans rien annoncer encore', async () => {
    const { press, nextRequest, thumbs, status, thumb } = await asMember(
      aTally({ up: 4, down: 2 }),
    );

    await press(LIKE);
    const put = await nextRequest(castVote('gratin'));
    TestBed.tick();

    expect(put.request.body).toEqual({ value: 1 });
    expect(thumbs()).toEqual([
      { name: 'J’aime 5', pressed: 'true' },
      { name: 'Je n’aime pas 2', pressed: 'false' },
    ]);
    expect(spriteIconsIn(thumb(LIKE))).toEqual(['thumbs-up-fill']);
    expect(status()).toBe('');
  });

  it('adopte les compteurs servis et annonce le vote une fois acquitté', async () => {
    const { press, nextRequest, thumbs, status, fixture, notices } = await asMember(
      aTally({ up: 4, down: 2 }),
    );

    await press(LIKE);
    (await nextRequest(castVote('gratin'))).flush(aTally({ up: 9, down: 1, mine: 1 }));
    await vi.waitFor(() => {
      TestBed.tick();
      expect(status()).toBe('Vous aimez cette recette.');
    });
    await fixture.whenStable();

    expect(thumbs()).toEqual([
      { name: 'J’aime 9', pressed: 'true' },
      { name: 'Je n’aime pas 1', pressed: 'false' },
    ]);
    expect(notices()).toEqual([]);
  });

  it('retire le vote par un clic sur le pouce déjà levé', async () => {
    const { press, nextRequest, thumbs, status, fixture, httpMock } = await asMember(
      aTally({ up: 5, down: 2, mine: 1 }),
    );

    await press(LIKE);
    const retract = await nextRequest(retractVote('gratin'));
    TestBed.tick();
    const optimistic = thumbs();
    retract.flush(aTally({ up: 4, down: 2, mine: null }));
    await vi.waitFor(() => {
      TestBed.tick();
      expect(status()).toBe('Vote retiré.');
    });
    await fixture.whenStable();

    httpMock.expectNone(castVote('gratin'));
    expect(optimistic).toEqual([
      { name: 'J’aime 4', pressed: 'false' },
      { name: 'Je n’aime pas 2', pressed: 'false' },
    ]);
    expect(thumbs()).toEqual([
      { name: 'J’aime 4', pressed: 'false' },
      { name: 'Je n’aime pas 2', pressed: 'false' },
    ]);
  });

  it('change le vote par un clic sur l’autre pouce', async () => {
    const { press, nextRequest, thumbs, status, fixture, httpMock } = await asMember(
      aTally({ up: 5, down: 2, mine: 1 }),
    );

    await press(DISLIKE);
    const put = await nextRequest(castVote('gratin'));
    TestBed.tick();
    const optimistic = thumbs();
    put.flush(aTally({ up: 4, down: 3, mine: -1 }));
    await vi.waitFor(() => {
      TestBed.tick();
      expect(status()).toBe('Vous n’aimez pas cette recette.');
    });
    await fixture.whenStable();

    httpMock.expectNone(retractVote('gratin'));
    expect(put.request.body).toEqual({ value: -1 });
    expect(optimistic).toEqual([
      { name: 'J’aime 4', pressed: 'false' },
      { name: 'Je n’aime pas 3', pressed: 'true' },
    ]);
    expect(thumbs()).toEqual(optimistic);
  });

  it('vote au clavier : Tab mène aux pouces, Espace baisse le pouce', async () => {
    const { thumb, nextRequest, thumbs } = await asMember(aTally({ up: 1, down: 0 }));

    await userEvent.tab();
    const first = document.activeElement;
    await userEvent.tab();
    const second = document.activeElement;
    await userEvent.keyboard(' ');
    const put = await nextRequest(castVote('gratin'));
    TestBed.tick();

    expect(first).toBe(thumb(LIKE));
    expect(second).toBe(thumb(DISLIKE));
    expect(put.request.body).toEqual({ value: -1 });
    expect(thumbs()).toEqual([
      { name: 'J’aime 1', pressed: 'false' },
      { name: 'Je n’aime pas 1', pressed: 'true' },
    ]);
  });

  it.each(WRITE_FAILURES.filter(({ status }) => status !== 401))(
    'revient au vote d’avant et notifie l’échec sur $label',
    async ({ reply, kind, message }) => {
      const { press, nextRequest, thumbs, status, notices, fixture } = await asMember(
        aTally({ up: 5, down: 2, mine: 1 }),
      );

      await press(DISLIKE);
      reply(await nextRequest(castVote('gratin')));
      await vi.waitFor(() => {
        expect(notices()).toEqual([{ kind, text: message }]);
      });
      await fixture.whenStable();

      expect(thumbs()).toEqual([
        { name: 'J’aime 5', pressed: 'true' },
        { name: 'Je n’aime pas 2', pressed: 'false' },
      ]);
      expect(status()).toBe('');
    },
  );
});

describe('RecipeFeedback — clics rapprochés', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('ignore les clics sur un pouce tant que le vote précédent est en vol', async () => {
    const { press, nextRequest, thumbs, writes } = await asMember(aTally({ up: 4, down: 2 }));

    await press(LIKE);
    const put = await nextRequest(castVote('gratin'));
    await press(LIKE);
    await press(DISLIKE);
    const concurrent = writes();

    expect(put.request.body).toEqual({ value: 1 });
    expect(concurrent).toEqual([]);
    expect(thumbs()).toEqual([
      { name: 'J’aime 5', pressed: 'true' },
      { name: 'Je n’aime pas 2', pressed: 'false' },
    ]);
  });

  it('accepte un nouveau vote une fois le précédent acquitté', async () => {
    const { press, nextRequest, status, fixture } = await asMember(aTally({ up: 4, down: 2 }));
    await press(LIKE);
    (await nextRequest(castVote('gratin'))).flush(aTally({ up: 5, down: 2, mine: 1 }));
    await vi.waitFor(() => {
      TestBed.tick();
      expect(status()).toBe('Vous aimez cette recette.');
    });
    await fixture.whenStable();

    await press(LIKE);
    const retract = await nextRequest(retractVote('gratin'));

    expect(retract.request.method).toBe('DELETE');
  });

  it('accepte un nouveau vote après un échec', async () => {
    const { press, nextRequest, notices, fixture } = await asMember(aTally({ up: 4, down: 2 }));
    await press(LIKE);
    (await nextRequest(castVote('gratin'))).flush(
      { type: 'about:blank', title: 'Erreur interne', status: 500 },
      { status: 500, statusText: 'Erreur' },
    );
    await vi.waitFor(() => {
      expect(notices()).toHaveLength(1);
    });
    await fixture.whenStable();

    await press(DISLIKE);
    const put = await nextRequest(castVote('gratin'));

    expect(put.request.body).toEqual({ value: -1 });
  });

  it('ignore la réponse d’un vote arrivée après l’ouverture d’une autre recette', async () => {
    const { press, nextRequest, thumbs, fixture, httpMock } = await asMember(
      aTally({ up: 4, down: 2 }),
    );
    await press(LIKE);
    const put = await nextRequest(castVote('gratin'));

    fixture.componentInstance.recipe.set(SOUPE);
    (await nextRequest(readVotes('soupe'))).flush(aTally({ up: 1, down: 7, mine: -1 }));
    await answerComments(httpMock);
    await vi.waitFor(() => {
      TestBed.tick();
      expect(thumbs()[0]?.name).toBe('J’aime 1');
    });
    put.flush(aTally({ up: 9, down: 0, mine: 1 }));
    await fixture.whenStable();
    TestBed.tick();

    expect(thumbs()).toEqual([
      { name: 'J’aime 1', pressed: 'false' },
      { name: 'Je n’aime pas 7', pressed: 'true' },
    ]);
  });
});

describe('RecipeFeedback — visiteur', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('invite un visiteur à se connecter sans envoyer de vote ni changer les compteurs', async () => {
    const { press, view, thumbs, writes, notices, fixture } = await asVisitor(
      aTally({ up: 3, down: 1 }),
    );
    const hintBefore = view.queryByText('Connectez-vous pour voter.');

    await press(LIKE);
    await fixture.whenStable();

    expect(hintBefore).toBeNull();
    expect(view.getByText('Connectez-vous pour voter.')).toBeTruthy();
    expect(writes()).toEqual([]);
    expect(notices()).toEqual([]);
    expect(thumbs()).toEqual([
      { name: 'J’aime 3', pressed: 'false' },
      { name: 'Je n’aime pas 1', pressed: 'false' },
    ]);
  });

  it('mène à la connexion avec le retour vers la page d’origine', async () => {
    const { press, view, router, fixture } = await asVisitor(aTally());
    await press(DISLIKE);
    await fixture.whenStable();
    const link = view.getByRole('link', { name: 'Se connecter' });
    const href = link.getAttribute('href');

    await userEvent.click(link);
    await fixture.whenStable();

    expect(href).toBe('/connexion?returnUrl=%2Fcompte%2Ffavoris');
    expect(router.url).toBe('/connexion?returnUrl=%2Fcompte%2Ffavoris');
  });
});

describe('RecipeFeedback — accessibilité', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it.each([
    {
      state: 'un membre au pouce levé',
      open: () => asMember(aTally({ up: 2, down: 1, mine: 1 })),
    },
    {
      state: 'un visiteur invité à se connecter',
      open: async () => {
        const fiche = await asVisitor(aTally({ up: 2, down: 1 }));
        await fiche.press(LIKE);
        await fiche.fixture.whenStable();
        fiche.view.getByRole('link', { name: 'Se connecter' });
        return fiche;
      },
    },
  ])(
    'ne présente aucune violation WCAG 2.2 AA détectable par axe pour $state',
    async ({ open }) => {
      const { fixture } = await open();

      const results = await axe.run(fixture.nativeElement as HTMLElement, AXE_OPTIONS);

      expect(
        results.violations.map(
          (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
        ),
      ).toEqual([]);
    },
  );
});

const MINUTE = 60_000;
const MORE = 'Voir plus';
const SIGN_IN_TO_COMMENT = 'Se connecter pour commenter';
const EMPTY = 'Aucun avis pour l’instant. Soyez la première personne à donner le vôtre.';
const READ_FAILED = 'Les commentaires n’ont pas pu être chargés.';
const NUMBERED_BODY = /Commentaire n°\d+/;

const numbered = (from: number, count: number): RecipeComment[] =>
  Array.from({ length: count }, (_, i) => {
    const n = from + i;
    return aComment({
      id: `c-${String(n)}`,
      body: `Commentaire n°${String(n).padStart(2, '0')}`,
      createdAt: new Date(NOW - (n + 1) * MINUTE).toISOString(),
    });
  });

const bodiesOf = (comments: readonly RecipeComment[]) => comments.map((c) => c.body);

const serve =
  (page: CommentPage): Reply =>
  (req) => {
    req.flush(page);
  };

const serverDown = refuse(500, { type: 'about:blank', title: 'Erreur interne', status: 500 });

const openComments = async (
  session: object | null,
  reply: Reply,
  deferBlockBehavior = DeferBlockBehavior.Playthrough,
) => {
  const fiche = await mountFeedback(deferBlockBehavior);
  await answerReader(fiche.httpMock, session);
  (await fiche.nextRequest(readVotes('gratin'))).flush(aTally());
  reply(await fiche.nextRequest(readComments('gratin')));
  await fiche.fixture.whenStable();
  const { view } = fiche;
  const articles = () => view.queryAllByRole('article');
  const shownBodies = () =>
    articles().map((article) => NUMBERED_BODY.exec(article.textContent)?.[0] ?? null);
  const more = () => view.queryByRole('button', { name: MORE });
  const timeOf = (article: HTMLElement) => {
    const time = article.querySelector('time');
    return {
      datetime: time?.getAttribute('datetime'),
      title: time?.getAttribute('title'),
      text: time?.textContent.trim(),
    };
  };
  const loadMore = async (cursor: string): Promise<TestRequest> => {
    const button = more();
    expect(button).not.toBeNull();
    if (button) await userEvent.click(button);
    return fiche.nextRequest(readComments('gratin', cursor));
  };
  const shown = (count: number) =>
    vi.waitFor(() => {
      TestBed.tick();
      expect(articles()).toHaveLength(count);
    });
  return { ...fiche, articles, shownBodies, more, timeOf, loadMore, shown };
};

const commentsOf = (page: CommentPage, session: object | null = aSessionBody()) =>
  openComments(session, serve(page));

describe('RecipeFeedback — lecture des commentaires', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('affiche chaque commentaire avec son auteur, son type, son texte et sa date, la date exacte au survol', async () => {
    const { articles, timeOf } = await commentsOf(
      aCommentPage([
        aComment({
          id: 'c-2',
          authorName: 'Bob',
          kind: 'suggestion',
          body: 'Un peu moins de crème ?',
          createdAt: '2026-11-11T10:00:00.000Z',
        }),
        aComment({
          id: 'c-1',
          authorName: 'Ana',
          kind: 'avis',
          body: 'Parfait avec une salade verte.',
          createdAt: '2026-11-10T09:00:00.000Z',
        }),
      ]),
    );

    const [newer, older] = articles();
    assert(newer && older, 'deux commentaires attendus');
    expect(articles()).toHaveLength(2);
    expect(within(newer).getByText('Bob')).toBeTruthy();
    expect(within(newer).getByText('Suggestion de modification')).toBeTruthy();
    expect(within(newer).getByText('Un peu moins de crème ?')).toBeTruthy();
    expect(timeOf(newer)).toEqual({
      datetime: '2026-11-11T10:00:00.000Z',
      title: '11 novembre 2026 à 11:00',
      text: 'il y a 2 heures',
    });
    expect(within(older).getByText('Ana')).toBeTruthy();
    expect(within(older).getByText('Avis')).toBeTruthy();
    expect(within(older).getByText('Parfait avec une salade verte.')).toBeTruthy();
    expect(timeOf(older)).toEqual({
      datetime: '2026-11-10T09:00:00.000Z',
      title: '10 novembre 2026 à 10:00',
      text: 'hier',
    });
  });

  it('ne lit les commentaires qu’une fois le lecteur connu, en une seule requête', async () => {
    const { httpMock, nextRequest } = await mountFeedback();
    TestBed.tick();
    const beforeSession = httpMock.match(isCommentsRead).length;

    await answerReader(httpMock, aSessionBody());
    await nextRequest(readComments('gratin'));

    expect(beforeSession).toBe(0);
    expect(httpMock.match(isCommentsRead)).toEqual([]);
  });

  it('invite à laisser le premier avis quand la recette n’a aucun commentaire', async () => {
    const { view, articles, more } = await commentsOf(aCommentPage());

    expect(view.getByText(EMPTY)).toBeTruthy();
    expect(articles()).toEqual([]);
    expect(more()).toBeNull();
  });

  it('affiche le HTML d’un commentaire comme du texte, sans l’interpréter', async () => {
    const hostile = '<img src=x onerror="alert(1)"><b>Miam</b>';
    const { articles } = await commentsOf(aCommentPage([aComment({ body: hostile })]));

    const [article] = articles();
    assert(article, 'un commentaire attendu');
    expect(within(article).getByText(hostile)).toBeTruthy();
    expect(article.querySelectorAll('img, b')).toHaveLength(0);
  });

  it('montre les commentaires à un visiteur et le mène à la connexion pour commenter', async () => {
    const { view, articles, router, fixture } = await commentsOf(
      aCommentPage(numbered(0, 2)),
      null,
    );
    const link = view.getByRole('link', { name: SIGN_IN_TO_COMMENT });
    const href = link.getAttribute('href');

    await userEvent.click(link);
    await fixture.whenStable();

    expect(articles()).toHaveLength(2);
    expect(href).toBe('/connexion?returnUrl=%2Fcompte%2Ffavoris');
    expect(router.url).toBe('/connexion?returnUrl=%2Fcompte%2Ffavoris');
  });

  it('ne propose pas à un membre de se connecter pour commenter', async () => {
    const { view } = await commentsOf(aCommentPage(numbered(0, 2)));

    expect(view.queryByRole('link', { name: SIGN_IN_TO_COMMENT })).toBeNull();
  });
});

describe('RecipeFeedback — « Voir plus »', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('ajoute les pages suivantes à la suite, puis retire le bouton en fin de liste', async () => {
    const { loadMore, shownBodies, more, fixture, shown } = await commentsOf(
      aCommentPage(numbered(0, 10), 'suite-1'),
    );
    const firstPage = shownBodies();

    (await loadMore('suite-1')).flush(aCommentPage(numbered(10, 10), 'suite-2'));
    await shown(20);
    const twoPages = shownBodies();
    const moreAfterTwo = more();
    (await loadMore('suite-2')).flush(aCommentPage(numbered(20, 2)));
    await shown(22);
    await fixture.whenStable();

    expect(firstPage).toEqual(bodiesOf(numbered(0, 10)));
    expect(twoPages).toEqual(bodiesOf(numbered(0, 20)));
    expect(moreAfterTwo).not.toBeNull();
    expect(shownBodies()).toEqual(bodiesOf(numbered(0, 22)));
    expect(more()).toBeNull();
  });

  it('demande la page suivante au curseur reçu, 10 commentaires à la fois', async () => {
    const { loadMore } = await commentsOf(aCommentPage(numbered(0, 10), 'suite-1'));

    const req = await loadMore('suite-1');

    expect(new URL(req.request.urlWithParams, 'http://localhost').searchParams.get('limit')).toBe(
      '10',
    );
  });

  it('porte le focus sur le premier commentaire ajouté', async () => {
    const { loadMore, articles, fixture, shown } = await commentsOf(
      aCommentPage(numbered(0, 10), 'suite-1'),
    );

    (await loadMore('suite-1')).flush(aCommentPage(numbered(10, 3)));
    await shown(13);
    await fixture.whenStable();

    await vi.waitFor(() => {
      expect(document.activeElement).toBe(articles()[10]);
    });
    expect(articles()[10]?.textContent).toContain('Commentaire n°10');
  });

  it('ne charge qu’une page pour un double clic sur « Voir plus »', async () => {
    const { more, nextRequest, httpMock, shownBodies, fixture, shown } = await commentsOf(
      aCommentPage(numbered(0, 10), 'suite-1'),
    );
    const button = more();
    assert(button, 'bouton « Voir plus » attendu');

    await userEvent.dblClick(button);
    const req = await nextRequest(readComments('gratin', 'suite-1'));
    const concurrent = httpMock.match(isCommentsRead);
    req.flush(aCommentPage(numbered(10, 2)));
    await shown(12);
    await fixture.whenStable();

    expect(concurrent).toEqual([]);
    expect(shownBodies()).toEqual(bodiesOf(numbered(0, 12)));
  });

  it('notifie l’échec de « Voir plus », garde la liste et permet de réessayer', async () => {
    const { loadMore, shownBodies, more, notices, fixture } = await commentsOf(
      aCommentPage(numbered(0, 10), 'suite-1'),
    );

    serverDown(await loadMore('suite-1'));
    await vi.waitFor(() => {
      expect(notices()).toEqual([
        { kind: 'error', text: 'Le service est indisponible. Réessayez plus tard.' },
      ]);
    });
    await fixture.whenStable();
    const afterFailure = shownBodies();
    const retry = await loadMore('suite-1');

    expect(afterFailure).toEqual(bodiesOf(numbered(0, 10)));
    expect(more()).not.toBeNull();
    expect(retry.request.method).toBe('GET');
  });

  it('ignore une page arrivée après l’ouverture d’une autre recette', async () => {
    const { loadMore, nextRequest, shownBodies, fixture, articles } = await commentsOf(
      aCommentPage(numbered(0, 10), 'suite-1'),
    );
    const stale = await loadMore('suite-1');

    fixture.componentInstance.recipe.set(SOUPE);
    (await nextRequest(readVotes('soupe'))).flush(aTally());
    (await nextRequest(readComments('soupe'))).flush(aCommentPage(numbered(40, 1)));
    await vi.waitFor(() => {
      TestBed.tick();
      expect(shownBodies()).toEqual(bodiesOf(numbered(40, 1)));
    });
    stale.flush(aCommentPage(numbered(10, 3)));
    await fixture.whenStable();
    TestBed.tick();

    expect(shownBodies()).toEqual(bodiesOf(numbered(40, 1)));
    expect(articles()).toHaveLength(1);
  });
});

describe('RecipeFeedback — échec de lecture des commentaires', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it.each([
    { label: 'une erreur serveur', reply: serverDown },
    { label: 'une panne réseau', reply: networkFailure },
  ])(
    'annonce l’échec sur $label, sans notification, et propose de réessayer',
    async ({ reply }) => {
      const { view, articles, notices } = await openComments(aSessionBody(), reply);

      expect(view.getByText(READ_FAILED)).toBeTruthy();
      expect(view.getByRole('button', { name: 'Réessayer' })).toBeTruthy();
      expect(view.queryByText(EMPTY)).toBeNull();
      expect(articles()).toEqual([]);
      expect(notices()).toEqual([]);
    },
  );

  it('recharge les commentaires par « Réessayer »', async () => {
    const { view, nextRequest, shownBodies, fixture } = await openComments(
      aSessionBody(),
      serverDown,
    );

    await userEvent.click(view.getByRole('button', { name: 'Réessayer' }));
    (await nextRequest(readComments('gratin'))).flush(aCommentPage(numbered(0, 2)));
    await fixture.whenStable();

    expect(shownBodies()).toEqual(bodiesOf(numbered(0, 2)));
    expect(view.queryByText(READ_FAILED)).toBeNull();
  });
});

describe('RecipeFeedback — accessibilité des commentaires', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it.each([
    {
      state: 'une liste à compléter par « Voir plus »',
      open: () => commentsOf(aCommentPage(numbered(0, 10), 'suite-1')),
    },
    {
      state: 'un visiteur devant une liste vide',
      open: () => commentsOf(aCommentPage(), null),
    },
    {
      state: 'un échec de lecture',
      open: () => openComments(aSessionBody(), serverDown),
    },
  ])(
    'ne présente aucune violation WCAG 2.2 AA détectable par axe pour $state',
    async ({ open }) => {
      const { fixture } = await open();

      const results = await axe.run(fixture.nativeElement as HTMLElement, AXE_OPTIONS);

      expect(
        results.violations.map(
          (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
        ),
      ).toEqual([]);
    },
  );
});

const COMMENT_FIELD = 'Votre commentaire';
const TOO_LONG = 'Le commentaire ne doit pas dépasser 500 caractères.';
const EMPTY_BODY = 'Écrivez votre commentaire.';
const EDITED_AT = '2026-11-11T11:30:00.000Z';

const MINE = aComment({
  id: 'c-1',
  authorName: 'Ana Lefèvre',
  kind: 'avis',
  body: 'Texte d’origine',
  createdAt: '2026-11-11T10:00:00.000Z',
  canEdit: true,
  canDelete: true,
});
const BOBS = aComment({
  id: 'c-2',
  authorName: 'Bob',
  kind: 'suggestion',
  body: 'Un peu moins de crème ?',
  createdAt: '2026-11-11T09:00:00.000Z',
  canEdit: false,
  canDelete: true,
});

const outsideArticles = <T extends HTMLElement>(elements: readonly T[]): T => {
  const [element, ...others] = elements.filter((el) => el.closest('[role="article"]') === null);
  assert(element && others.length === 0, 'un seul élément hors des commentaires attendu');
  return element;
};

const asField = (element: HTMLElement): HTMLTextAreaElement | HTMLInputElement => {
  assert(
    element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement,
    'champ de saisie attendu',
  );
  return element;
};

const asRadio = (element: HTMLElement): HTMLInputElement => {
  assert(element instanceof HTMLInputElement, 'bouton radio attendu');
  return element;
};

const describedTexts = (element: HTMLElement): string[] =>
  (element.getAttribute('aria-describedby') ?? '')
    .split(/\s+/)
    .filter((id) => id !== '')
    .map((id) => document.getElementById(id)?.textContent.trim() ?? `#${id} absent`)
    .sort();

const escapesReaching = (host: HTMLElement): { count: number } => {
  const seen = { count: 0 };
  host.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') seen.count++;
  });
  return seen;
};

const deleted: Reply = (req) => {
  req.flush(null, { status: 204, statusText: 'No Content' });
};

const notFound = refuse(404, { type: 'about:blank', title: 'Ressource introuvable', status: 404 });

const openWriting = async (
  comments: readonly RecipeComment[] = [],
  session: object | null = aSessionBody(),
  deferBlockBehavior = DeferBlockBehavior.Playthrough,
) => {
  const fiche = await openComments(session, serve(aCommentPage(comments)), deferBlockBehavior);
  const { view, fixture, nextRequest, httpMock } = fiche;

  const creationField = () =>
    asField(outsideArticles(view.getAllByRole('textbox', { name: COMMENT_FIELD })));
  if (session !== null && deferBlockBehavior === DeferBlockBehavior.Playthrough) {
    await vi.waitFor(() => {
      TestBed.tick();
      creationField();
    });
  }
  const creationKind = (name: 'Avis' | 'Suggestion de modification') =>
    asRadio(outsideArticles(view.getAllByRole('radio', { name })));
  const publishButton = () => view.getByRole('button', { name: 'Publier' });
  const draft = async (text: string) => {
    await userEvent.click(creationField());
    await userEvent.paste(text);
  };
  const articleOf = (text: string) => {
    const article = view.queryAllByRole('article').find((a) => a.textContent.includes(text));
    assert(article, `commentaire « ${text} » attendu`);
    return article;
  };
  const articleWith = (text: string) =>
    view.queryAllByRole('article').filter((a) => a.textContent.includes(text));
  const startEditing = async (text: string) => {
    const article = articleOf(text);
    await userEvent.click(within(article).getByRole('button', { name: 'Modifier' }));
    await fixture.whenStable();
    const inside = within(article);
    if (deferBlockBehavior === DeferBlockBehavior.Playthrough) {
      await vi.waitFor(() => {
        TestBed.tick();
        inside.getByRole('textbox', { name: COMMENT_FIELD });
      });
    }
    return {
      article,
      inside,
      field: () => asField(inside.getByRole('textbox', { name: COMMENT_FIELD })),
      kind: (name: 'Avis' | 'Suggestion de modification') =>
        asRadio(inside.getByRole('radio', { name })),
    };
  };
  const confirmations = () => view.queryAllByRole('alertdialog');
  const askToDelete = async (text: string, title: string) => {
    await userEvent.click(within(articleOf(text)).getByRole('button', { name: 'Supprimer' }));
    await fixture.whenStable();
    const dialog = asDialog(view.getByRole('alertdialog', { name: title }));
    return { dialog, inside: within(dialog) };
  };
  const writesOf = (match: Match) => httpMock.match(match);
  const settled = async () => {
    await fixture.whenStable();
    TestBed.tick();
  };
  return {
    ...fiche,
    creationField,
    creationKind,
    publishButton,
    draft,
    articleOf,
    articleWith,
    startEditing,
    confirmations,
    askToDelete,
    writesOf,
    settled,
    nextRequest,
  };
};

describe('RecipeFeedback — publier un commentaire', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('propose à un membre d’écrire un avis, type « Avis » choisi par défaut, compteur à zéro', async () => {
    const { creationField, creationKind } = await openWriting();

    expect(creationField().value).toBe('');
    expect(creationKind('Avis').checked).toBe(true);
    expect(creationKind('Suggestion de modification').checked).toBe(false);
    expect(describedTexts(creationField())).toEqual(['0/500']);
  });

  it('ne propose pas d’écrire à un visiteur', async () => {
    const { view } = await openWriting([], null);

    expect(view.queryByRole('textbox', { name: COMMENT_FIELD })).toBeNull();
    expect(view.queryByRole('button', { name: 'Publier' })).toBeNull();
  });

  it('compte les caractères saisis sur 500', async () => {
    const { draft, creationField } = await openWriting();

    await draft('Parfait, merci !');

    expect(describedTexts(creationField())).toEqual(['16/500']);
  });

  it.each([
    { label: 'un texte vide', text: '', message: EMPTY_BODY, counter: '0/500' },
    { label: 'un texte fait d’espaces', text: '   ', message: EMPTY_BODY, counter: '3/500' },
    {
      label: 'un texte de 501 caractères',
      text: 'a'.repeat(501),
      message: TOO_LONG,
      counter: '501/500',
    },
  ])(
    'refuse $label sans rien envoyer et le dit sous le champ',
    async ({ text, message, counter }) => {
      const { draft, creationField, publishButton, writesOf, settled } = await openWriting();
      if (text !== '') await draft(text);

      await userEvent.click(publishButton());
      await settled();

      expect(writesOf(publishComment('gratin'))).toEqual([]);
      expect(creationField().getAttribute('aria-invalid')).toBe('true');
      expect(describedTexts(creationField())).toEqual([counter, message].sort());
      expect(document.activeElement).toBe(creationField());
    },
  );

  it('accepte un texte de 500 caractères exactement', async () => {
    const { draft, publishButton, nextRequest } = await openWriting();
    await draft('b'.repeat(500));

    await userEvent.click(publishButton());
    const req = await nextRequest(publishComment('gratin'));

    expect(req.request.body).toEqual({ kind: 'avis', body: 'b'.repeat(500) });
  });

  it('publie le type choisi et le texte, ajoute le commentaire en tête, vide le formulaire et l’annonce', async () => {
    const {
      draft,
      creationKind,
      creationField,
      publishButton,
      nextRequest,
      articles,
      shown,
      notices,
      fixture,
    } = await openWriting([BOBS]);
    await userEvent.click(creationKind('Suggestion de modification'));
    await draft('Ajoutez une pincée de muscade.');

    await userEvent.click(publishButton());
    const req = await nextRequest(publishComment('gratin'));
    req.flush(
      aComment({
        id: 'c-9',
        authorName: 'Ana Lefèvre',
        kind: 'suggestion',
        body: 'Ajoutez une pincée de muscade.',
        createdAt: new Date(NOW).toISOString(),
        canEdit: true,
        canDelete: true,
      }),
      { status: 201, statusText: 'Created' },
    );
    await shown(2);
    await fixture.whenStable();

    expect(req.request.body).toEqual({
      kind: 'suggestion',
      body: 'Ajoutez une pincée de muscade.',
    });
    const [newest, older] = articles();
    assert(newest && older, 'deux commentaires attendus');
    expect(within(newest).getByText('Ajoutez une pincée de muscade.')).toBeTruthy();
    expect(within(newest).getByText('Suggestion de modification')).toBeTruthy();
    expect(within(older).getByText('Un peu moins de crème ?')).toBeTruthy();
    expect(creationField().value).toBe('');
    expect(creationKind('Avis').checked).toBe(true);
    expect(describedTexts(creationField())).toEqual(['0/500']);
    expect(notices()).toEqual([{ kind: 'success', text: 'Commentaire publié.' }]);
  });

  it('remplace l’invitation à laisser le premier avis par le commentaire publié', async () => {
    const { view, draft, publishButton, nextRequest, shown } = await openWriting();
    await draft('Premier avis.');

    await userEvent.click(publishButton());
    (await nextRequest(publishComment('gratin'))).flush(
      aComment({ id: 'c-9', body: 'Premier avis.', canEdit: true, canDelete: true }),
      { status: 201, statusText: 'Created' },
    );
    await shown(1);

    expect(view.queryByText(EMPTY)).toBeNull();
  });

  it('n’envoie qu’une publication pour un double clic sur « Publier »', async () => {
    const { draft, publishButton, nextRequest, writesOf } = await openWriting();
    await draft('Parfait.');

    await userEvent.dblClick(publishButton());
    const req = await nextRequest(publishComment('gratin'));
    const concurrent = writesOf(publishComment('gratin'));

    expect(req.request.body).toEqual({ kind: 'avis', body: 'Parfait.' });
    expect(concurrent).toEqual([]);
  });

  it.each(WRITE_FAILURES)(
    'notifie l’échec de la publication sur $label et garde le brouillon',
    async ({ reply, kind, message }) => {
      const {
        draft,
        creationKind,
        creationField,
        publishButton,
        nextRequest,
        notices,
        articles,
        fixture,
      } = await openWriting([BOBS]);
      await userEvent.click(creationKind('Suggestion de modification'));
      await draft('Ajoutez une pincée de muscade.');

      await userEvent.click(publishButton());
      reply(await nextRequest(publishComment('gratin')));
      await vi.waitFor(() => {
        expect(notices()).toEqual([{ kind, text: message }]);
      });
      await fixture.whenStable();

      expect(creationField().value).toBe('Ajoutez une pincée de muscade.');
      expect(creationKind('Suggestion de modification').checked).toBe(true);
      expect(articles()).toHaveLength(1);
    },
  );
});

describe('RecipeFeedback — Échap dans le formulaire de publication', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('garde Échap pour le brouillon en cours, sans le laisser fermer la fiche', async () => {
    const { draft, creationField, fixture } = await openWriting();
    const escapes = escapesReaching(fixture.nativeElement as HTMLElement);
    await draft('Brouillon en cours');

    await userEvent.keyboard('{Escape}');
    await fixture.whenStable();

    expect(escapes.count).toBe(0);
    expect(creationField().value).toBe('Brouillon en cours');
  });

  it('laisse Échap fermer la fiche quand le formulaire est vide', async () => {
    const { creationField, fixture } = await openWriting();
    const escapes = escapesReaching(fixture.nativeElement as HTMLElement);
    await userEvent.click(creationField());

    await userEvent.keyboard('{Escape}');

    expect(escapes.count).toBe(1);
  });
});

describe('RecipeFeedback — actions proposées sur un commentaire', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it.each([
    {
      label: 'à son auteur',
      rights: { canEdit: true, canDelete: true },
      actions: ['Modifier', 'Supprimer'],
    },
    {
      label: 'à la propriétaire de la recette',
      rights: { canEdit: false, canDelete: true },
      actions: ['Supprimer'],
    },
    { label: 'aux autres lecteurs', rights: { canEdit: false, canDelete: false }, actions: [] },
  ])('ne propose $label que les actions permises', async ({ rights, actions }) => {
    const { articles } = await openWriting([aComment({ id: 'c-1', ...rights })]);

    const [article] = articles();
    assert(article, 'un commentaire attendu');
    expect(
      within(article)
        .queryAllByRole('button')
        .map((button) => button.textContent.trim()),
    ).toEqual(actions);
  });

  it('distingue les boutons de chaque commentaire par son auteur, sans changer leur nom', async () => {
    const { articleOf } = await openWriting([MINE, BOBS]);

    const [mine, bobs] = [articleOf('Texte d’origine'), articleOf('Un peu moins de crème ?')].map(
      (article) =>
        describedTexts(within(article).getByRole('button', { name: 'Supprimer' })).join(' '),
    );

    expect(mine).toContain('Ana Lefèvre');
    expect(bobs).toContain('Bob');
    expect(mine).not.toContain('Bob');
  });

  it('signale « (modifié) » sur un commentaire modifié, et seulement sur lui', async () => {
    const { articleOf } = await openWriting([aComment({ ...BOBS, editedAt: EDITED_AT }), MINE]);

    expect(within(articleOf('Un peu moins de crème ?')).getByText('(modifié)')).toBeTruthy();
    expect(within(articleOf('Texte d’origine')).queryByText('(modifié)')).toBeNull();
  });
});

describe('RecipeFeedback — modifier son commentaire', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('remplit le formulaire avec le type et le texte du commentaire', async () => {
    const { startEditing } = await openWriting([aComment({ ...MINE, kind: 'suggestion' })]);

    const { field, kind, inside } = await startEditing('Texte d’origine');

    expect(field().value).toBe('Texte d’origine');
    expect(kind('Suggestion de modification').checked).toBe(true);
    expect(kind('Avis').checked).toBe(false);
    expect(inside.getByRole('button', { name: 'Enregistrer' })).toBeTruthy();
    expect(inside.getByRole('button', { name: 'Annuler' })).toBeTruthy();
  });

  it('enregistre la modification, met la ligne à jour avec « (modifié) » et l’annonce', async () => {
    const { startEditing, nextRequest, notices, articleOf, fixture } = await openWriting([
      MINE,
      BOBS,
    ]);
    const { field, kind, inside } = await startEditing('Texte d’origine');
    await userEvent.clear(field());
    await userEvent.type(field(), 'Texte corrigé');
    await userEvent.click(kind('Suggestion de modification'));

    await userEvent.click(inside.getByRole('button', { name: 'Enregistrer' }));
    const req = await nextRequest(editComment('c-1'));
    req.flush(
      aComment({ ...MINE, kind: 'suggestion', body: 'Texte corrigé', editedAt: EDITED_AT }),
    );
    await vi.waitFor(() => {
      TestBed.tick();
      expect(notices()).toEqual([{ kind: 'success', text: 'Commentaire modifié.' }]);
    });
    await fixture.whenStable();

    expect(req.request.body).toEqual({ kind: 'suggestion', body: 'Texte corrigé' });
    const article = articleOf('Texte corrigé');
    expect(within(article).getByText('Suggestion de modification')).toBeTruthy();
    expect(within(article).getByText('(modifié)')).toBeTruthy();
    expect(within(article).queryByRole('textbox')).toBeNull();
    expect(document.activeElement).toBe(within(article).getByRole('button', { name: 'Modifier' }));
  });

  it('refuse d’enregistrer un texte vide et le dit sous le champ', async () => {
    const { startEditing, writesOf, settled } = await openWriting([MINE]);
    const { field, inside } = await startEditing('Texte d’origine');
    await userEvent.clear(field());

    await userEvent.click(inside.getByRole('button', { name: 'Enregistrer' }));
    await settled();

    expect(writesOf(editComment('c-1'))).toEqual([]);
    expect(field().getAttribute('aria-invalid')).toBe('true');
    expect(describedTexts(field())).toContain(EMPTY_BODY);
  });

  it.each([
    {
      way: '« Annuler »',
      cancel: async (article: HTMLElement) => {
        await userEvent.click(within(article).getByRole('button', { name: 'Annuler' }));
      },
    },
    {
      way: 'Échap',
      cancel: async () => {
        await userEvent.keyboard('{Escape}');
      },
    },
  ])(
    'abandonne la modification sur $way, sans rien envoyer ni fermer la fiche',
    async ({ cancel }) => {
      const { startEditing, writesOf, articleOf, fixture } = await openWriting([MINE]);
      const escapes = escapesReaching(fixture.nativeElement as HTMLElement);
      const { field, article: editing } = await startEditing('Texte d’origine');
      await userEvent.clear(field());
      await userEvent.type(field(), 'Brouillon abandonné');

      await cancel(editing);
      await fixture.whenStable();

      const article = articleOf('Texte d’origine');
      expect(writesOf(editComment('c-1'))).toEqual([]);
      expect(within(article).queryByRole('textbox')).toBeNull();
      expect(within(article).queryByText('(modifié)')).toBeNull();
      expect(escapes.count).toBe(0);
      expect(document.activeElement).toBe(
        within(article).getByRole('button', { name: 'Modifier' }),
      );
    },
  );

  it('retire le commentaire et prévient quand il n’existe plus', async () => {
    const { startEditing, nextRequest, notices, articleWith, articles, fixture } =
      await openWriting([MINE, BOBS]);
    const { inside } = await startEditing('Texte d’origine');

    await userEvent.click(inside.getByRole('button', { name: 'Enregistrer' }));
    notFound(await nextRequest(editComment('c-1')));
    await vi.waitFor(() => {
      expect(notices()).toEqual([{ kind: 'warning', text: 'Ce commentaire n’existe plus.' }]);
    });
    await fixture.whenStable();

    expect(articleWith('Texte d’origine')).toEqual([]);
    expect(articles()).toHaveLength(1);
  });

  it('notifie un autre échec de modification et garde le brouillon', async () => {
    const { startEditing, nextRequest, notices, fixture } = await openWriting([MINE]);
    const { field, inside } = await startEditing('Texte d’origine');
    await userEvent.clear(field());
    await userEvent.type(field(), 'Texte corrigé');

    await userEvent.click(inside.getByRole('button', { name: 'Enregistrer' }));
    serverDown(await nextRequest(editComment('c-1')));
    await vi.waitFor(() => {
      expect(notices()).toEqual([
        { kind: 'error', text: 'Le service est indisponible. Réessayez plus tard.' },
      ]);
    });
    await fixture.whenStable();

    expect(field().value).toBe('Texte corrigé');
  });
});

describe('RecipeFeedback — supprimer un commentaire', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('demande confirmation à l’auteur dans la modale maison, focus sur « Annuler »', async () => {
    const { askToDelete, view } = await openWriting([MINE]);

    const { dialog, inside } = await askToDelete(
      'Texte d’origine',
      'Supprimer votre commentaire ?',
    );

    expect(
      view.getByRole('alertdialog', {
        name: 'Supprimer votre commentaire ?',
        description: 'Cette action est définitive.',
      }),
    ).toBe(dialog);
    expect(inside.getAllByRole('button').map((button) => button.textContent.trim())).toEqual([
      'Annuler',
      'Supprimer',
    ]);
    expect(document.activeElement).toBe(inside.getByRole('button', { name: 'Annuler' }));
  });

  it('nomme l’auteur du commentaire quand la propriétaire de la recette le supprime', async () => {
    const { askToDelete } = await openWriting([BOBS]);

    const { dialog } = await askToDelete(
      'Un peu moins de crème ?',
      'Supprimer le commentaire de Bob ?',
    );

    expect(dialog.getAttribute('aria-modal')).toBe('true');
  });

  it('ne supprime rien sur « Annuler »', async () => {
    const { askToDelete, writesOf, confirmations, articleWith, settled } = await openWriting([
      MINE,
    ]);
    const { inside } = await askToDelete('Texte d’origine', 'Supprimer votre commentaire ?');

    await userEvent.click(inside.getByRole('button', { name: 'Annuler' }));
    await settled();

    expect(writesOf(deleteComment('c-1'))).toEqual([]);
    expect(confirmations()).toEqual([]);
    expect(articleWith('Texte d’origine')).toHaveLength(1);
  });

  it.each([
    { who: 'l’auteur', comment: MINE, title: 'Supprimer votre commentaire ?' },
    {
      who: 'la propriétaire de la recette',
      comment: BOBS,
      title: 'Supprimer le commentaire de Bob ?',
    },
  ])(
    'supprime après « Supprimer » par $who, retire la ligne, l’annonce et rend le focus au titre',
    async ({ comment, title }) => {
      const other = aComment({ id: 'c-5', body: 'Commentaire qui reste' });
      const {
        askToDelete,
        nextRequest,
        notices,
        articles,
        articleWith,
        confirmations,
        view,
        fixture,
      } = await openWriting([comment, other]);
      const { inside } = await askToDelete(comment.body, title);

      await userEvent.click(inside.getByRole('button', { name: 'Supprimer' }));
      deleted(await nextRequest(deleteComment(comment.id)));
      await vi.waitFor(() => {
        TestBed.tick();
        expect(notices()).toEqual([{ kind: 'success', text: 'Commentaire supprimé.' }]);
      });
      await fixture.whenStable();

      expect(confirmations()).toEqual([]);
      expect(articleWith(comment.body)).toEqual([]);
      expect(articles()).toHaveLength(1);
      await vi.waitFor(() => {
        expect(document.activeElement).toBe(view.getByRole('heading', { level: 3 }));
      });
    },
  );

  it('retire le commentaire et prévient quand il n’existe déjà plus', async () => {
    const { askToDelete, nextRequest, notices, articleWith, fixture } = await openWriting([MINE]);
    const { inside } = await askToDelete('Texte d’origine', 'Supprimer votre commentaire ?');

    await userEvent.click(inside.getByRole('button', { name: 'Supprimer' }));
    notFound(await nextRequest(deleteComment('c-1')));
    await vi.waitFor(() => {
      expect(notices()).toEqual([{ kind: 'warning', text: 'Ce commentaire n’existe plus.' }]);
    });
    await fixture.whenStable();

    expect(articleWith('Texte d’origine')).toEqual([]);
  });

  it('garde le commentaire et notifie un refus de suppression', async () => {
    const { askToDelete, nextRequest, notices, articleWith, fixture } = await openWriting([BOBS]);
    const { inside } = await askToDelete(
      'Un peu moins de crème ?',
      'Supprimer le commentaire de Bob ?',
    );
    const forbidden = WRITE_FAILURES.find(({ status }) => status === 403);
    assert(forbidden, 'refus 403 attendu');

    await userEvent.click(inside.getByRole('button', { name: 'Supprimer' }));
    forbidden.reply(await nextRequest(deleteComment('c-2')));
    await vi.waitFor(() => {
      expect(notices()).toEqual([{ kind: forbidden.kind, text: forbidden.message }]);
    });
    await fixture.whenStable();

    expect(articleWith('Un peu moins de crème ?')).toHaveLength(1);
  });
});

describe('RecipeFeedback — accessibilité de l’écriture', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it.each([
    {
      state: 'un formulaire en erreur au-dessus de commentaires à modifier ou supprimer',
      open: async () => {
        const fiche = await openWriting([MINE, BOBS]);
        await userEvent.click(fiche.publishButton());
        await fiche.settled();
        expect(fiche.creationField().getAttribute('aria-invalid')).toBe('true');
        return fiche;
      },
    },
    {
      state: 'un commentaire en cours de modification',
      open: async () => {
        const fiche = await openWriting([MINE, BOBS]);
        await fiche.startEditing('Texte d’origine');
        return fiche;
      },
    },
    {
      state: 'la confirmation de suppression ouverte',
      open: async () => {
        const fiche = await openWriting([MINE]);
        await fiche.askToDelete('Texte d’origine', 'Supprimer votre commentaire ?');
        return fiche;
      },
    },
  ])(
    'ne présente aucune violation WCAG 2.2 AA détectable par axe pour $state',
    async ({ open }) => {
      const { fixture } = await open();

      const results = await axe.run(fixture.nativeElement as HTMLElement, AXE_OPTIONS);

      expect(
        results.violations.map(
          (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
        ),
      ).toEqual([]);
    },
  );
});

const renderDeferred = async (fixture: ComponentFixture<unknown>) => {
  for (const block of await fixture.getDeferBlocks()) await block.render(DeferBlockState.Complete);
};

describe('RecipeFeedback — chargement différé des formulaires', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('ne rend le formulaire de publication qu’une fois son bloc différé chargé', async () => {
    const { view, fixture, creationField } = await openWriting(
      [],
      aSessionBody(),
      DeferBlockBehavior.Manual,
    );
    const beforeLoading = view.queryAllByRole('textbox', { name: COMMENT_FIELD });

    await renderDeferred(fixture);

    expect(beforeLoading).toEqual([]);
    expect(creationField().value).toBe('');
  });

  it('ne rend le formulaire de modification qu’une fois son bloc différé chargé', async () => {
    const { fixture, startEditing } = await openWriting(
      [MINE],
      aSessionBody(),
      DeferBlockBehavior.Manual,
    );
    const { inside, field } = await startEditing('Texte d’origine');
    const beforeLoading = inside.queryAllByRole('textbox', { name: COMMENT_FIELD });

    await renderDeferred(fixture);

    expect(beforeLoading).toEqual([]);
    expect(field().value).toBe('Texte d’origine');
  });
});

const readOnly = (comment: RecipeComment) => ({ ...comment, canEdit: false, canDelete: false });

const openFullBlock = async (session: object | null) => {
  const comments = session === null ? [readOnly(MINE), readOnly(BOBS)] : [MINE, BOBS];
  const fiche = await openComments(session, serve(aCommentPage(comments, 'suite-1')));
  if (session !== null) {
    await vi.waitFor(() => {
      TestBed.tick();
      outsideArticles(fiche.view.getAllByRole('textbox', { name: COMMENT_FIELD }));
    });
  }
  return fiche;
};

const focusedName = (): string => {
  const focused = document.activeElement;
  if (focused instanceof HTMLInputElement || focused instanceof HTMLTextAreaElement) {
    return focused.labels?.[0]?.textContent.trim() ?? '';
  }
  return focused?.textContent.replace(/\s+/g, ' ').trim() ?? '';
};

const tabThrough = async (count: number): Promise<string[]> => {
  const visited: string[] = [];
  for (let i = 0; i < count; i++) {
    await userEvent.tab();
    visited.push(focusedName());
  }
  return visited;
};

describe('RecipeFeedback — parcours complet au clavier', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it('mène un membre, touche Tab après touche Tab, des pouces au formulaire, aux actions des commentaires puis à « Voir plus », qu’Entrée charge', async () => {
    const { nextRequest } = await openFullBlock(aSessionBody());

    const visited = await tabThrough(9);
    await userEvent.keyboard('{Enter}');
    const next = await nextRequest(readComments('gratin', 'suite-1'));
    next.flush(aCommentPage());

    expect(visited).toEqual([
      'J’aime 0',
      'Je n’aime pas 0',
      'Avis',
      COMMENT_FIELD,
      'Publier',
      'Modifier',
      'Supprimer',
      'Supprimer',
      MORE,
    ]);
  });

  it('mène un visiteur des pouces au lien de connexion puis à « Voir plus », sans autre arrêt', async () => {
    await openFullBlock(null);

    const visited = await tabThrough(4);

    expect(visited).toEqual(['J’aime 0', 'Je n’aime pas 0', SIGN_IN_TO_COMMENT, MORE]);
  });
});

describe('RecipeFeedback — accessibilité du bloc complet', () => {
  afterEach(() => {
    localStorage.clear();
  });

  it.each([
    {
      state: 'un membre devant les pouces, le formulaire, ses actions et « Voir plus »',
      session: aSessionBody(),
    },
    {
      state: 'un visiteur devant les pouces, le lien de connexion, la liste et « Voir plus »',
      session: null,
    },
  ])(
    'ne présente aucune violation WCAG 2.2 AA détectable par axe pour $state',
    async ({ session }) => {
      const { fixture } = await openFullBlock(session);

      const results = await axe.run(fixture.nativeElement as HTMLElement, AXE_OPTIONS);

      expect(
        results.violations.map(
          (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
        ),
      ).toEqual([]);
    },
  );
});

describe('RecipeFeedback — commentaire masqué', () => {
  const HIDDEN_AT = '2026-11-11T11:30:00.000Z';

  afterEach(() => {
    localStorage.clear();
  });

  it.each([
    {
      reader: 'son auteur',
      session: aSessionBody(),
      comments: [aComment({ ...MINE, hiddenAt: HIDDEN_AT }), BOBS],
      hiddenText: 'Texte d’origine',
      visibleText: 'Un peu moins de crème ?',
      actions: ['Modifier', 'Supprimer'],
    },
  ])(
    'marque d’un badge le commentaire masqué lu par $reader, et seulement lui',
    async ({ session, comments, hiddenText, visibleText, actions }) => {
      const { articleOf } = await openWriting(comments, session);

      const hidden = articleOf(hiddenText);
      expect(hiddenBadgesIn(hidden)).toHaveLength(1);
      expect(hiddenBadgesIn(articleOf(visibleText))).toEqual([]);
      expect(
        within(hidden)
          .queryAllByRole('button')
          .map((button) => button.textContent.trim()),
      ).toEqual(actions);
    },
  );

  it('ne présente aucune violation WCAG 2.2 AA détectable par axe avec un commentaire masqué', async () => {
    const { fixture, articleOf } = await openWriting([
      aComment({ ...MINE, hiddenAt: HIDDEN_AT }),
      BOBS,
    ]);

    const results = await axe.run(fixture.nativeElement as HTMLElement, AXE_OPTIONS);

    expect(hiddenBadgesIn(articleOf('Texte d’origine'))).toHaveLength(1);
    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});
