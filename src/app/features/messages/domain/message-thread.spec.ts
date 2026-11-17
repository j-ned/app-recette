import type { Message } from '../../../core/models/message.model';
import type { Recipe } from '../../../core/models/recipe.model';
import { aRecipe } from '../../recipes/testing/recipe.builder';
import { aMessage, aSentMessage, aThreadPage } from '../testing/messages-http';
import {
  chronological,
  citedRecipes,
  threadOf,
  toMessageRow,
  withOlderPage,
  withSent,
  withoutMessage,
} from './message-thread';

const NOW = Date.parse('2026-11-17T09:00:30.000Z');

const numbered = (n: number, overrides: Partial<Message> = {}): Message =>
  aMessage({
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    body: `Message n°${String(n)}`,
    ...overrides,
  });

// Le serveur sert chaque page du plus récent au plus ancien.
const newestFirst = (...ns: number[]): Message[] => ns.map((n) => numbered(n));

const bodiesOf = (messages: readonly Message[]): string[] => messages.map(({ body }) => body);

describe('threadOf et chronological (fil d’une conversation)', () => {
  it('rend la première page du plus ancien au plus récent et garde son curseur', () => {
    const state = threadOf(aThreadPage({ items: newestFirst(3, 2, 1), nextCursor: 'suite-1' }));

    expect(bodiesOf(chronological(state))).toEqual(['Message n°1', 'Message n°2', 'Message n°3']);
    expect(state.nextCursor).toBe('suite-1');
  });

  it('inverse l’ordre servi sans retrier par date', () => {
    const sameInstant = '2026-11-17T08:00:00.000Z';
    const state = threadOf(
      aThreadPage({
        items: [numbered(1, { sentAt: sameInstant }), numbered(2, { sentAt: sameInstant })],
      }),
    );

    expect(bodiesOf(chronological(state))).toEqual(['Message n°2', 'Message n°1']);
  });

  it('rend un fil vide sans curseur pour une conversation sans message', () => {
    const state = threadOf(aThreadPage());

    expect(chronological(state)).toEqual([]);
    expect(state.nextCursor).toBeNull();
  });
});

describe('withOlderPage (messages précédents)', () => {
  it('place la page plus ancienne avant les messages affichés et adopte son curseur', () => {
    const first = threadOf(aThreadPage({ items: newestFirst(5, 4), nextCursor: 'suite-1' }));

    const state = withOlderPage(
      first,
      aThreadPage({ items: newestFirst(3, 2), nextCursor: 'suite-2' }),
    );

    expect(bodiesOf(chronological(state))).toEqual([
      'Message n°2',
      'Message n°3',
      'Message n°4',
      'Message n°5',
    ]);
    expect(state.nextCursor).toBe('suite-2');
  });

  it('n’a plus de curseur une fois la dernière page reçue', () => {
    const first = threadOf(aThreadPage({ items: newestFirst(2), nextCursor: 'suite-1' }));

    expect(withOlderPage(first, aThreadPage({ items: newestFirst(1) })).nextCursor).toBeNull();
  });

  it('ne répète pas un message déjà affiché', () => {
    const first = threadOf(aThreadPage({ items: newestFirst(3, 2), nextCursor: 'suite-1' }));

    const state = withOlderPage(first, aThreadPage({ items: newestFirst(2, 1) }));

    expect(bodiesOf(chronological(state))).toEqual(['Message n°1', 'Message n°2', 'Message n°3']);
  });

  it('laisse intact le fil d’origine', () => {
    const first = threadOf(aThreadPage({ items: newestFirst(2), nextCursor: 'suite-1' }));

    withOlderPage(first, aThreadPage({ items: newestFirst(1) }));

    expect(bodiesOf(chronological(first))).toEqual(['Message n°2']);
    expect(first.nextCursor).toBe('suite-1');
  });
});

describe('withSent (message envoyé)', () => {
  it('ajoute le message envoyé à la fin du fil, sans toucher au curseur', () => {
    const first = threadOf(aThreadPage({ items: newestFirst(2, 1), nextCursor: 'suite-1' }));

    const state = withSent(first, aSentMessage(numbered(9, { fromViewer: true })));

    expect(bodiesOf(chronological(state))).toEqual(['Message n°1', 'Message n°2', 'Message n°9']);
    expect(state.nextCursor).toBe('suite-1');
  });

  it('garde l’ordre quand des messages précédents arrivent après un envoi', () => {
    const first = threadOf(aThreadPage({ items: newestFirst(3), nextCursor: 'suite-1' }));

    const state = withOlderPage(
      withSent(first, aSentMessage(numbered(9, { fromViewer: true }))),
      aThreadPage({ items: newestFirst(2, 1) }),
    );

    expect(bodiesOf(chronological(state))).toEqual([
      'Message n°1',
      'Message n°2',
      'Message n°3',
      'Message n°9',
    ]);
  });

  it('laisse intact le fil d’origine', () => {
    const first = threadOf(aThreadPage({ items: newestFirst(1) }));

    withSent(first, aSentMessage(numbered(9, { fromViewer: true })));

    expect(bodiesOf(chronological(first))).toEqual(['Message n°1']);
  });
});

describe('toMessageRow (bulle d’un message)', () => {
  it('nomme le correspondant pour un message reçu, avec sa date relative et exacte', () => {
    expect(
      toMessageRow(
        aMessage({
          id: '7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
          body: 'À demain pour la tarte !',
          sentAt: '2026-11-17T08:55:30.000Z',
          fromViewer: false,
        }),
        'Cléo Durand',
        NOW,
        [],
      ),
    ).toEqual({
      id: '7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
      author: 'Cléo Durand',
      body: 'À demain pour la tarte !',
      fromViewer: false,
      sentAt: '2026-11-17T08:55:30.000Z',
      sentAgo: 'il y a 5 minutes',
      sentAtExact: '17 novembre 2026 à 09:55',
      citation: null,
    });
  });

  it('signe « Vous » son propre message', () => {
    const row = toMessageRow(
      aMessage({ fromViewer: true, sentAt: '2026-11-16T09:00:30.000Z' }),
      'Cléo Durand',
      NOW,
      [],
    );

    expect([row.author, row.fromViewer, row.sentAgo]).toEqual(['Vous', true, 'hier']);
  });
});

const TARTE = aRecipe({
  id: 'tarte',
  title: 'Tarte aux poireaux',
  category: 'Classiques & Terroir',
  imageUrl: 'https://images.example.com/tarte.jpg',
  prepTimeMinutes: 30,
  cookTimeMinutes: 45,
});
const GRATIN = aRecipe({ id: 'gratin', title: 'Gratin dauphinois' });
const SOUPE = aRecipe({ id: 'soupe', title: 'Soupe au pistou' });

const citing = (n: number, recipeId: string): Message =>
  numbered(n, { citation: { kind: 'recipe', recipeId } });

const idsOf = (recipes: readonly Recipe[]): string[] => recipes.map(({ id }) => id);

describe('toMessageRow (recette citée)', () => {
  it('résout une citation lisible en carte : titre, photo, catégorie et durée totale', () => {
    const row = toMessageRow(citing(1, 'tarte'), 'Cléo Durand', NOW, [GRATIN, TARTE]);

    expect(row.citation).toEqual({
      kind: 'recipe',
      recipeId: 'tarte',
      title: 'Tarte aux poireaux',
      imageUrl: 'https://images.example.com/tarte.jpg',
      category: 'Classiques & Terroir',
      minutesLabel: '75 min',
    });
  });

  it('rend la mention indisponible pour une citation que le lecteur ne peut pas lire', () => {
    const row = toMessageRow(
      numbered(1, { citation: { kind: 'unavailable' } }),
      'Cléo Durand',
      NOW,
      [TARTE],
    );

    expect(row.citation).toEqual({ kind: 'unavailable' });
  });

  it('rend la mention indisponible quand la recette citée n’a pas été jointe', () => {
    const row = toMessageRow(citing(1, 'tarte'), 'Cléo Durand', NOW, [GRATIN]);

    expect(row.citation).toEqual({ kind: 'unavailable' });
  });
});

describe('citedRecipes (recettes citées connues du fil)', () => {
  it('reprend les recettes jointes à la première page', () => {
    const state = threadOf(aThreadPage({ items: [citing(1, 'tarte')], recipes: [TARTE] }));

    expect(citedRecipes(state)).toEqual([TARTE]);
  });

  it('ajoute celles d’une page précédente sans répéter une recette déjà connue, dont la version affichée est gardée', () => {
    const first = threadOf(
      aThreadPage({ items: [citing(3, 'tarte')], recipes: [TARTE], nextCursor: 'suite-1' }),
    );
    const renamed = aRecipe({ id: 'tarte', title: 'Tarte aux poireaux revisitée' });

    const state = withOlderPage(
      first,
      aThreadPage({ items: [citing(2, 'gratin'), citing(1, 'tarte')], recipes: [GRATIN, renamed] }),
    );

    expect(citedRecipes(state)).toEqual([TARTE, GRATIN]);
  });

  it('ajoute la recette jointe à un message envoyé, une seule fois', () => {
    const first = threadOf(aThreadPage({ items: [citing(1, 'tarte')], recipes: [TARTE] }));

    const once = withSent(first, aSentMessage(citing(8, 'soupe'), [SOUPE]));
    const twice = withSent(once, aSentMessage(citing(9, 'tarte'), [TARTE]));

    expect(idsOf(citedRecipes(twice))).toEqual(['tarte', 'soupe']);
  });

  it('laisse intactes les recettes du fil d’origine', () => {
    const first = threadOf(
      aThreadPage({ items: [citing(2, 'tarte')], recipes: [TARTE], nextCursor: 'suite-1' }),
    );

    withOlderPage(first, aThreadPage({ items: [citing(1, 'gratin')], recipes: [GRATIN] }));
    withSent(first, aSentMessage(citing(9, 'soupe'), [SOUPE]));

    expect(idsOf(citedRecipes(first))).toEqual(['tarte']);
  });
});

describe('withoutMessage (message supprimé)', () => {
  it('retire le message du fil en gardant l’ordre, le curseur et les recettes connues', () => {
    const first = threadOf(
      aThreadPage({ items: newestFirst(3, 2, 1), recipes: [TARTE], nextCursor: 'suite-1' }),
    );

    const state = withoutMessage(first, numbered(2).id);

    expect(bodiesOf(chronological(state))).toEqual(['Message n°1', 'Message n°3']);
    expect(state.nextCursor).toBe('suite-1');
    expect(citedRecipes(state)).toEqual([TARTE]);
  });

  it('laisse le fil tel quel pour un message absent', () => {
    const first = threadOf(aThreadPage({ items: newestFirst(2, 1), nextCursor: 'suite-1' }));

    const state = withoutMessage(first, numbered(9).id);

    expect(bodiesOf(chronological(state))).toEqual(['Message n°1', 'Message n°2']);
    expect(state.nextCursor).toBe('suite-1');
  });

  it('laisse intact le fil d’origine', () => {
    const first = threadOf(aThreadPage({ items: newestFirst(2, 1) }));

    withoutMessage(first, numbered(1).id);

    expect(bodiesOf(chronological(first))).toEqual(['Message n°1', 'Message n°2']);
  });
});
