import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import type { Message } from '../../../core/models/message.model';
import { normalized } from '../../groups/testing/group-page.harness';
import { aRecipe } from '../../recipes/testing/recipe.builder';
import {
  CONVERSATION_ID,
  CONVERSATION_URL,
  axeViolations,
  numbered,
  openConversation,
} from '../testing/conversation-app.harness';
import { aThreadPage, markReadArrival, threadArrival } from '../testing/messages-http';

const UNAVAILABLE = 'Recette indisponible';

const TARTE = aRecipe({
  id: 'tarte',
  title: 'Tarte aux poireaux',
  synopsis: 'Poireaux fondants et pâte brisée maison.',
  category: 'Classiques & Terroir',
  imageUrl: 'https://images.example.com/tarte.jpg',
  prepTimeMinutes: 30,
  cookTimeMinutes: 45,
});
const GRATIN = aRecipe({
  id: 'gratin',
  title: 'Gratin dauphinois',
  synopsis: 'Pommes de terre, crème et une pointe d’ail.',
  category: 'Classiques & Terroir',
  imageUrl: 'https://images.example.com/gratin.jpg',
  prepTimeMinutes: 20,
  cookTimeMinutes: 60,
});

const citing = (n: number, recipeId: string, overrides: Partial<Message> = {}): Message =>
  numbered(n, { citation: { kind: 'recipe', recipeId }, ...overrides });

const unavailable = (n: number): Message => numbered(n, { citation: { kind: 'unavailable' } });

const openThread = (
  items: readonly Message[],
  recipes = [TARTE],
  nextCursor: string | null = null,
) =>
  openConversation([
    threadArrival(CONVERSATION_ID, { items: [...items], recipes, nextCursor }),
    markReadArrival(CONVERSATION_ID, 0),
  ]);

type ThreadApp = Awaited<ReturnType<typeof openThread>>;

const item = (app: ThreadApp, index: number): HTMLElement => {
  const found = app.items()[index];
  if (found === undefined) throw new Error(`message n°${String(index + 1)} attendu`);
  return found;
};

const cardButton = (element: HTMLElement): HTMLElement | null =>
  within(element).queryByRole('button', { name: /^Voir la recette / });

const CARD_NAMES = [TARTE, GRATIN].map(({ title }) => `Voir la recette ${title}`);

// Nom de la carte de chaque message, dans l'ordre du fil ; `null` pour un message sans carte.
const cardNames = (app: ThreadApp): (string | null)[] =>
  app.items().map((element) => {
    const name = CARD_NAMES.find(
      (candidate) => within(element).queryByRole('button', { name: candidate }) !== null,
    );
    if (name !== undefined) return name;
    return cardButton(element) === null ? null : 'carte au nom inattendu';
  });

describe('ConversationPage — recettes citées dans le fil', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  describe('carte d’une recette lisible', () => {
    it('montre dans le message un bouton « Voir la recette {titre} », la catégorie et la durée totale', async () => {
      const app = await openThread([citing(1, 'tarte')]);

      const message = within(item(app, 0));
      expect(
        message.getByRole('button', { name: 'Voir la recette Tarte aux poireaux' }),
      ).toBeTruthy();
      expect(message.getByText('Classiques & Terroir')).toBeTruthy();
      expect(message.getByText('75 min')).toBeTruthy();
      expect(app.bodies()).toEqual(['Message n°1']);
    });

    it('montre la photo de la recette, décorative', async () => {
      const app = await openThread([citing(1, 'tarte')]);

      const images = Array.from(item(app, 0).querySelectorAll('img'));

      expect(images.map((image) => [image.getAttribute('src'), image.getAttribute('alt')])).toEqual(
        [['https://images.example.com/tarte.jpg', '']],
      );
    });

    it('montre aussi la carte d’une recette citée dans son propre message', async () => {
      const app = await openThread([citing(2, 'tarte', { fromViewer: true }), numbered(1)]);

      expect(cardNames(app)).toEqual([null, 'Voir la recette Tarte aux poireaux']);
    });

    it('ouvre la fiche complète de la recette citée, sans quitter la conversation', async () => {
      const app = await openThread([citing(1, 'tarte')]);

      await userEvent.click(
        within(item(app, 0)).getByRole('button', { name: 'Voir la recette Tarte aux poireaux' }),
      );
      await app.settle();

      expect(app.view.getByRole('button', { name: 'Fermer' })).toBeTruthy();
      expect(
        app.view
          .getAllByRole('heading', { level: 2 })
          .map(normalized)
          .filter((text) => text === 'Tarte aux poireaux'),
      ).toEqual(['Tarte aux poireaux']);
      expect(app.view.getByText('Poireaux fondants et pâte brisée maison.')).toBeTruthy();
      expect(app.router.url).toBe(CONVERSATION_URL);
    });
  });

  describe('recette indisponible', () => {
    it('dit « Recette indisponible » sans bouton, photo ni titre', async () => {
      const app = await openThread([unavailable(1)], []);

      const message = item(app, 0);
      expect(normalized(within(message).getByText(UNAVAILABLE))).toBe(UNAVAILABLE);
      expect(within(message).queryAllByRole('button')).toEqual([]);
      expect(message.querySelectorAll('img')).toHaveLength(0);
    });

    it('dit « Recette indisponible » quand la recette citée n’a pas été jointe au fil', async () => {
      const app = await openThread([citing(1, 'gratin')], [TARTE]);

      const message = item(app, 0);
      expect(normalized(within(message).getByText(UNAVAILABLE))).toBe(UNAVAILABLE);
      expect(cardButton(message)).toBeNull();
      expect(message.textContent).not.toContain('Tarte aux poireaux');
    });

    it('ne montre la carte que sous le message qui cite, ni carte ni mention sous les autres', async () => {
      const app = await openThread([citing(2, 'tarte'), numbered(1)]);

      const plain = item(app, 0);
      expect(cardNames(app)).toEqual([null, 'Voir la recette Tarte aux poireaux']);
      expect(within(plain).queryByText(UNAVAILABLE)).toBeNull();
      expect(plain.querySelectorAll('img')).toHaveLength(0);
    });
  });

  describe('messages précédents', () => {
    it('résout les citations d’une page précédente avec les recettes jointes à cette page', async () => {
      const app = await openThread([citing(31, 'tarte')], [TARTE], 'suite-1');

      (await app.loadOlder('suite-1')).flush(
        aThreadPage({ items: [citing(2, 'tarte'), citing(1, 'gratin')], recipes: [GRATIN, TARTE] }),
      );
      await app.shown(3);
      await app.settle();

      expect(cardNames(app)).toEqual([
        'Voir la recette Gratin dauphinois',
        'Voir la recette Tarte aux poireaux',
        'Voir la recette Tarte aux poireaux',
      ]);
    });

    it('ouvre la fiche d’une recette jointe à une page précédente', async () => {
      const app = await openThread([numbered(31)], [], 'suite-1');
      (await app.loadOlder('suite-1')).flush(
        aThreadPage({ items: [citing(1, 'gratin')], recipes: [GRATIN] }),
      );
      await app.shown(2);
      await app.settle();

      await userEvent.click(
        within(item(app, 0)).getByRole('button', { name: 'Voir la recette Gratin dauphinois' }),
      );
      await app.settle();

      expect(app.view.getByText('Pommes de terre, crème et une pointe d’ail.')).toBeTruthy();
    });
  });

  it('n’a aucune violation axe avec une carte et une mention indisponible', async () => {
    const app = await openThread([citing(2, 'tarte'), unavailable(1)]);

    expect(cardNames(app)).toEqual([null, 'Voir la recette Tarte aux poireaux']);
    expect(await axeViolations(app.root)).toEqual([]);
  });
});
