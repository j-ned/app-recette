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
import { aTally, castVote, isVotesRead, readVotes, retractVote } from '../testing/feedback-http';
import type { VoteTally } from '../../../core/models/recipe-vote.model';
import { NotificationStore } from '../../../core/notifications/notification-store';
import { shownNotices } from '../../../core/notifications/testing/shown-notices';
import { AuthGateway } from '../../auth/domain/auth.gateway';
import { HttpAuthGateway } from '../../auth/infra/http-auth.gateway';
import { SessionStore } from '../../auth/session.store';
import { answerSession } from '../../auth/testing/auth-page.harness';
import { aSessionBody } from '../../auth/testing/session-body.builder';
import { aRecipe } from '../../recipes/testing/recipe.builder';
import { WRITE_FAILURES } from '../../recipes/testing/write-failures';
import { spriteIconsIn } from '../../../shared/ui/icon/testing/sprite-icons';

const GRATIN = aRecipe({ id: 'gratin', title: 'Gratin dauphinois' });
const SOUPE = aRecipe({ id: 'soupe', title: 'Soupe au pistou' });

const THUMB = /^(J’aime|Je n’aime pas) \d+$/;
const ORIGIN = '/compte/favoris';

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

interface Match {
  readonly method: string;
  readonly url: string;
}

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
    const { press, nextRequest, thumbs, fixture } = await asMember(aTally({ up: 4, down: 2 }));
    await press(LIKE);
    const put = await nextRequest(castVote('gratin'));

    fixture.componentInstance.recipe.set(SOUPE);
    (await nextRequest(readVotes('soupe'))).flush(aTally({ up: 1, down: 7, mine: -1 }));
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
