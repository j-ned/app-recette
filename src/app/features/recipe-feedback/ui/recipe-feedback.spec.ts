import { assert } from 'vitest';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Router, provideRouter } from '@angular/router';
import { render, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { RecipeFeedback } from './recipe-feedback';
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
  isCommentsRead,
  isVotesRead,
  readComments,
  readVotes,
  retractVote,
} from '../testing/feedback-http';
import type { CommentPage, RecipeComment } from '../../../core/models/recipe-comment.model';
import { Clock } from '../../../core/time/clock';
import type { VoteTally } from '../../../core/models/recipe-vote.model';
import { NotificationStore } from '../../../core/notifications/notification-store';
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
import { aRecipe } from '../../recipes/testing/recipe.builder';
import { WRITE_FAILURES } from '../../recipes/testing/write-failures';
import { spriteIconsIn } from '../../../shared/ui/icon/testing/sprite-icons';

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
  imports: [RecipeFeedback],
  template: `<app-recipe-feedback [recipe]="recipe()" />`,
})
class FicheHost {
  readonly recipe = signal(GRATIN);
}

type Match = Parameters<HttpTestingController['expectOne']>[0];

const mountFeedback = async () => {
  const { fixture } = await render(FicheHost, {
    providers: [
      provideRouter([
        { path: 'compte/favoris', children: [] },
        { path: 'connexion', children: [] },
      ]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: AuthGateway, useClass: HttpAuthGateway },
      { provide: VotesGateway, useClass: HttpVotesGateway },
      { provide: CommentsGateway, useClass: HttpCommentsGateway },
      { provide: Clock, useValue: { now: () => NOW } },
    ],
  });
  TestBed.inject(SessionStore);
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

const openFiche = async (session: object | null, tally: VoteTally) => {
  const fiche = await mountFeedback();
  await answerSession(fiche.httpMock, session);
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

    await answerSession(httpMock, aSessionBody());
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

const openComments = async (session: object | null, reply: Reply) => {
  const fiche = await mountFeedback();
  await answerSession(fiche.httpMock, session);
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

    await answerSession(httpMock, aSessionBody());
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
