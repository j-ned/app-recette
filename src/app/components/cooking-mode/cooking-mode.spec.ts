import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { render, within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { CookingModeComponent } from './cooking-mode';
import { asDialog, openedAsModal } from '../../../testing/dialog-polyfill';
import { RecipeService } from '../../core/services/recipe.service';
import { RecipeGateway } from '../../features/recipes/domain/gateways/recipe.gateway';
import { HttpRecipeGateway } from '../../features/recipes/infra/http-recipe.gateway';
import { AuthGateway } from '../../features/auth/domain/auth.gateway';
import { HttpAuthGateway } from '../../features/auth/infra/http-auth.gateway';
import { answerSession } from '../../features/auth/testing/auth-page.harness';
import { aSessionBody } from '../../features/auth/testing/session-body.builder';
import { aRecipe } from '../../features/recipes/testing/recipe.builder';
import { LIST } from '../../features/recipes/testing/write-failures';
import { FavoritesGateway } from '../../features/favorites/domain/favorites.gateway';
import { HttpFavoritesGateway } from '../../features/favorites/infra/http-favorites.gateway';
import { answerAccountFavorites } from '../../features/favorites/testing/favorites-http';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;

const CELEBRATION = 'Bon appétit !';
const FIRST_STEP = 'Préparer les légumes';

const recipe = aRecipe({
  id: 'r-1',
  title: 'Gratin de la maison',
  imageUrl: 'https://images.example.com/gratin.jpg',
  steps: [
    { order: 1, title: FIRST_STEP, instruction: 'Épluchez et tranchez les pommes de terre.' },
    { order: 2, title: 'Monter le gratin', instruction: 'Alternez pommes de terre et crème.' },
    { order: 3, title: 'Cuire', instruction: 'Enfournez 45 minutes à 180 °C.' },
  ],
});

const shorterRecipe = aRecipe({
  id: 'r-2',
  title: 'Vinaigrette',
  steps: [
    { order: 1, title: 'Mélanger', instruction: 'Fouettez l’huile et le vinaigre.' },
    { order: 2, title: 'Assaisonner', instruction: 'Salez, poivrez.' },
  ],
});

const openCookingMode = async () => {
  const { fixture } = await render(CookingModeComponent, {
    providers: [
      provideRouter([]),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: RecipeGateway, useClass: HttpRecipeGateway },
      { provide: AuthGateway, useClass: HttpAuthGateway },
      { provide: FavoritesGateway, useClass: HttpFavoritesGateway },
    ],
  });
  const httpMock = TestBed.inject(HttpTestingController);
  await answerSession(httpMock, aSessionBody());
  TestBed.tick();
  httpMock.expectOne(LIST).flush([recipe]);
  await answerAccountFavorites(httpMock, []);
  await fixture.whenStable();

  const recipes = TestBed.inject(RecipeService);
  recipes.startCookingMode(recipe);
  await fixture.whenStable();
  const view = within(fixture.nativeElement as HTMLElement);

  const cookingTitle = () => view.queryByRole('heading', { level: 2, name: recipe.title });
  const stepHeading = (name: string) => view.getByRole('heading', { level: 3, name });
  const episode = () => view.getByText(/ÉPISODE \d+ SUR \d+/).textContent.trim();
  const celebrations = () => view.queryAllByRole('dialog', { name: CELEBRATION });

  const nextStep = async () => {
    await userEvent.click(view.getByRole('button', { name: 'Étape suivante →' }));
    await fixture.whenStable();
  };

  const reachLastStep = async () => {
    await nextStep();
    await nextStep();
    expect(episode()).toBe('ÉPISODE 3 SUR 3');
  };

  const finishLastStep = async () => {
    await reachLastStep();
    await userEvent.click(view.getByRole('button', { name: '🎉 Recette terminée !' }));
    await fixture.whenStable();
    const dialog = asDialog(view.getByRole('dialog', { name: CELEBRATION }));
    return { dialog, inside: within(dialog) };
  };

  const reopen = async (reopened = recipe) => {
    recipes.startCookingMode(reopened);
    await fixture.whenStable();
  };

  const quitPlayer = async () => {
    await userEvent.click(view.getByRole('button', { name: '✕ Quitter le lecteur' }));
    await fixture.whenStable();
  };

  return {
    fixture,
    view,
    recipes,
    cookingTitle,
    stepHeading,
    episode,
    celebrations,
    reachLastStep,
    finishLastStep,
    reopen,
    quitPlayer,
    nextStep,
  };
};

const LEAVE_WAYS = [
  [
    '« Terminer »',
    async (dialog: HTMLDialogElement) => {
      await userEvent.click(within(dialog).getByRole('button', { name: 'Terminer' }));
    },
  ],
  [
    'Échap',
    async () => {
      await userEvent.keyboard('{Escape}');
    },
  ],
] as const;

describe('CookingModeComponent — écran de fin', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('ouvre à la dernière étape une modale « Bon appétit ! » avec le titre et la photo de la recette', async () => {
    const { view, finishLastStep } = await openCookingMode();
    const { dialog, inside } = await finishLastStep();

    expect(
      view.getByRole('dialog', {
        name: CELEBRATION,
        description: 'Vous avez terminé « Gratin de la maison ».',
      }),
    ).toBe(dialog);
    expect(view.queryAllByRole('alertdialog')).toEqual([]);
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(openedAsModal(dialog)).toBe(true);
    expect(
      [...dialog.querySelectorAll('img')].map((img) => [img.getAttribute('src'), img.alt]),
    ).toEqual([['https://images.example.com/gratin.jpg', '']]);
    expect(inside.getAllByRole('button').map((button) => button.textContent.trim())).toEqual([
      'Terminer',
      'Recommencer',
    ]);
  });

  it('n’appelle jamais la boîte native du navigateur en terminant la recette', async () => {
    const nativeAlert = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
    const { finishLastStep } = await openCookingMode();

    await finishLastStep();

    expect(nativeAlert).not.toHaveBeenCalled();
  });

  it('place le focus sur « Terminer » et le fait boucler dans la modale avec Tab et Maj+Tab', async () => {
    const { finishLastStep } = await openCookingMode();
    const { inside } = await finishLastStep();
    const finish = inside.getByRole('button', { name: 'Terminer' });
    const restart = inside.getByRole('button', { name: 'Recommencer' });

    expect(document.activeElement).toBe(finish);
    const visited: (Element | null)[] = [];
    await userEvent.tab();
    visited.push(document.activeElement);
    await userEvent.tab();
    visited.push(document.activeElement);
    await userEvent.tab({ shift: true });
    visited.push(document.activeElement);
    await userEvent.tab({ shift: true });
    visited.push(document.activeElement);

    expect(visited).toEqual([restart, finish, restart, finish]);
  });

  it.each(LEAVE_WAYS)(
    'quitte le mode cuisine sur %s et reprend à l’étape 1 à la réouverture',
    async (_way, leave) => {
      const { fixture, recipes, cookingTitle, celebrations, episode, finishLastStep, reopen } =
        await openCookingMode();
      const { dialog } = await finishLastStep();

      await leave(dialog);
      await fixture.whenStable();

      expect(celebrations()).toEqual([]);
      expect(cookingTitle()).toBeNull();
      expect(recipes.cookingModeRecipe()).toBeNull();

      await reopen();
      expect(episode()).toBe('ÉPISODE 1 SUR 3');
      expect(celebrations()).toEqual([]);
    },
  );

  it('remet le minuteur à zéro et l’arrête quand on quitte par « Terminer »', async () => {
    const { fixture, view, reachLastStep, reopen } = await openCookingMode();
    await reachLastStep();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });

    await userEvent.click(view.getByRole('button', { name: 'Start' }));
    vi.advanceTimersByTime(3000);
    await fixture.whenStable();
    expect(view.getByText('00:03')).toBeTruthy();

    await userEvent.click(view.getByRole('button', { name: '🎉 Recette terminée !' }));
    await fixture.whenStable();
    const dialog = asDialog(view.getByRole('dialog', { name: CELEBRATION }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Terminer' }));
    await fixture.whenStable();
    await reopen();
    vi.advanceTimersByTime(5000);
    await fixture.whenStable();

    expect(view.getByText('00:00')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Start' })).toBeTruthy();
  });

  it('ignore un clic sur le fond : la modale et le mode cuisine restent ouverts', async () => {
    const { fixture, recipes, cookingTitle, episode, finishLastStep } = await openCookingMode();
    const { dialog } = await finishLastStep();

    await userEvent.click(dialog);
    await fixture.whenStable();

    expect(dialog.isConnected).toBe(true);
    expect(openedAsModal(dialog)).toBe(true);
    expect(cookingTitle()).not.toBeNull();
    expect(recipes.cookingModeRecipe()).toEqual(recipe);
    expect(episode()).toBe('ÉPISODE 3 SUR 3');
  });

  it('revient à l’étape 1 sur « Recommencer », ferme la modale et place le focus sur le titre de l’étape', async () => {
    const { fixture, recipes, cookingTitle, celebrations, episode, stepHeading, finishLastStep } =
      await openCookingMode();
    const { inside } = await finishLastStep();

    await userEvent.click(inside.getByRole('button', { name: 'Recommencer' }));
    await fixture.whenStable();

    expect(celebrations()).toEqual([]);
    expect(episode()).toBe('ÉPISODE 1 SUR 3');
    expect(cookingTitle()).not.toBeNull();
    expect(recipes.cookingModeRecipe()).toEqual(recipe);
    expect(document.activeElement).toBe(stepHeading(FIRST_STEP));
  });

  it('ne relève aucune violation axe sur l’écran de fin ouvert', async () => {
    const { finishLastStep } = await openCookingMode();
    const { dialog } = await finishLastStep();

    const results = await axe.run(dialog, AXE_OPTIONS);

    expect(results.violations).toEqual([]);
  });
});

describe('CookingModeComponent — « Quitter le lecteur »', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    localStorage.clear();
  });

  it('reprend à l’étape 1 quand une recette plus courte est ouverte après avoir quitté à la dernière étape', async () => {
    const { recipes, episode, reachLastStep, quitPlayer, reopen } = await openCookingMode();
    await reachLastStep();

    await quitPlayer();
    expect(recipes.cookingModeRecipe()).toBeNull();
    await reopen(shorterRecipe);

    expect(episode()).toBe('ÉPISODE 1 SUR 2');
  });

  it('arrête le minuteur et le remet à zéro quand on quitte le lecteur', async () => {
    const { fixture, view, quitPlayer, reopen } = await openCookingMode();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const intervals = vi.spyOn(globalThis, 'setInterval');
    const clearedIntervals = vi.spyOn(globalThis, 'clearInterval');
    await userEvent.click(view.getByRole('button', { name: 'Start' }));
    const timerIndex = intervals.mock.calls.findIndex(([, delay]) => delay === 1000);
    expect(timerIndex).toBeGreaterThanOrEqual(0);
    const timer: unknown = intervals.mock.results[timerIndex]?.value;
    await vi.advanceTimersByTimeAsync(3000);
    await fixture.whenStable();
    expect(view.getByText('00:03')).toBeTruthy();

    await quitPlayer();

    expect(timer).toBeDefined();
    expect(clearedIntervals).toHaveBeenCalledWith(timer);
    await reopen();
    await vi.advanceTimersByTimeAsync(5000);
    await fixture.whenStable();
    expect(view.getByText('00:00')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Start' })).toBeTruthy();
  });
});

describe('CookingModeComponent — chrono entre les étapes', () => {
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it('garde le chrono en marche en passant à l’étape suivante', async () => {
    const { fixture, view, nextStep } = await openCookingMode();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    await userEvent.click(view.getByRole('button', { name: 'Start' }));
    await vi.advanceTimersByTimeAsync(3000);

    await nextStep();
    await vi.advanceTimersByTimeAsync(2000);
    await fixture.whenStable();

    expect(view.getByText('00:05')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Pause' })).toBeTruthy();
  });

  it('garde le temps d’un chrono en pause en revenant à l’étape précédente', async () => {
    const { fixture, view, nextStep } = await openCookingMode();
    await nextStep();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    await userEvent.click(view.getByRole('button', { name: 'Start' }));
    await vi.advanceTimersByTimeAsync(4000);
    await userEvent.click(view.getByRole('button', { name: 'Pause' }));

    await userEvent.click(view.getByRole('button', { name: '← Étape précédente' }));
    await vi.advanceTimersByTimeAsync(3000);
    await fixture.whenStable();

    expect(view.getByText('00:04')).toBeTruthy();
    expect(view.getByRole('button', { name: 'Start' })).toBeTruthy();
  });
});

describe('CookingModeComponent — lecteur modal au clavier et au lecteur d’écran', () => {
  it('s’annonce comme une boîte de dialogue modale nommée par la recette', async () => {
    const { view } = await openCookingMode();

    const player = view.getByRole('dialog', { name: recipe.title });

    expect(player.getAttribute('aria-modal')).toBe('true');
  });

  it('place le focus sur le titre de l’étape à l’ouverture', async () => {
    const { stepHeading } = await openCookingMode();

    expect(document.activeElement).toBe(stepHeading(FIRST_STEP));
  });

  it('garde Tab et Maj+Tab dans le lecteur, en bouclant d’un bout à l’autre', async () => {
    const { view } = await openCookingMode();
    const controls = within(view.getByRole('dialog', { name: recipe.title }))
      .getAllByRole<HTMLButtonElement>('button')
      .filter((button) => !button.disabled);
    const first = controls.at(0);
    const last = controls.at(-1);
    if (!first || !last || first === last) throw new Error('Au moins deux boutons attendus');

    last.focus();
    await userEvent.tab();
    expect(document.activeElement).toBe(first);

    await userEvent.tab({ shift: true });
    expect(document.activeElement).toBe(last);
  });

  it('quitte le lecteur sur Échap', async () => {
    const { fixture, cookingTitle } = await openCookingMode();

    await userEvent.keyboard('{Escape}');
    await fixture.whenStable();

    expect(cookingTitle()).toBeNull();
  });
});

describe('CookingModeComponent — convives', () => {
  const curry = aRecipe({
    id: 'r-curry',
    title: 'Curry de lentilles',
    servings: 4,
    steps: [{ order: 1, title: 'Mouiller', instruction: "Ajouter 60 cl d'eau, cuire 15 min." }],
  });

  it('ajuste l’étape et annonce le nombre de convives choisi dans la fiche', async () => {
    const { view, fixture, recipes } = await openCookingMode();

    recipes.startCookingMode(curry, 8);
    await fixture.whenStable();

    expect(view.getByText("Ajouter 120 cl d'eau, cuire 15 min.")).toBeTruthy();
    expect(view.getByText('Pour 8 personnes')).toBeTruthy();
  });

  it('garde les quantités et les convives de la recette quand on ne les a pas changés', async () => {
    const { view, fixture, recipes } = await openCookingMode();

    recipes.startCookingMode(curry);
    await fixture.whenStable();

    expect(view.getByText("Ajouter 60 cl d'eau, cuire 15 min.")).toBeTruthy();
    expect(view.getByText('Pour 4 personnes')).toBeTruthy();
  });

  it('accorde « personne » au singulier pour un seul convive', async () => {
    const { view, fixture, recipes } = await openCookingMode();

    recipes.startCookingMode(curry, 1);
    await fixture.whenStable();

    expect(view.getByText('Pour 1 personne')).toBeTruthy();
  });
});
