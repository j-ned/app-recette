import type { Message, SentMessage, ThreadPage } from '../../../core/models/message.model';
import type { Recipe } from '../../../core/models/recipe.model';
import { exactDateTime, relativeTime } from '../../../core/time/relative-time';
import { totalMinutes } from '../../recipes/domain/catalog-filter';

type ThreadState = Readonly<{
  /** Du plus ancien au plus récent. */
  messages: readonly Message[];
  nextCursor: string | null;
  recipes: readonly Recipe[];
}>;

type CitationRow =
  | Readonly<{
      kind: 'recipe';
      recipeId: string;
      title: string;
      imageUrl: string;
      category: string;
      minutesLabel: string;
    }>
  | Readonly<{ kind: 'unavailable' }>;

export type MessageRow = Readonly<{
  id: string;
  author: string;
  body: string;
  fromViewer: boolean;
  sentAt: string;
  sentAgo: string;
  sentAtExact: string;
  citation: CitationRow | null;
}>;

// Le serveur sert chaque page du plus récent au plus ancien : son ordre fait foi, sans retri par date.
const oldestFirst = (page: ThreadPage): readonly Message[] => [...page.items].reverse();

// Une recette déjà connue garde la version affichée : une carte ne change pas sous les yeux du lecteur.
const withRecipes = (known: readonly Recipe[], joined: readonly Recipe[]): readonly Recipe[] => {
  const knownIds = new Set(known.map(({ id }) => id));
  return [...known, ...joined.filter(({ id }) => !knownIds.has(id))];
};

export function threadOf(page: ThreadPage): ThreadState {
  return { messages: oldestFirst(page), nextCursor: page.nextCursor, recipes: page.recipes };
}

export function withOlderPage(state: ThreadState, page: ThreadPage): ThreadState {
  const shownIds = new Set(state.messages.map(({ id }) => id));
  const older = oldestFirst(page).filter(({ id }) => !shownIds.has(id));
  return {
    messages: [...older, ...state.messages],
    nextCursor: page.nextCursor,
    recipes: withRecipes(state.recipes, page.recipes),
  };
}

export function withSent(state: ThreadState, sent: SentMessage): ThreadState {
  return {
    ...state,
    messages: [...state.messages, sent.item],
    recipes: withRecipes(state.recipes, sent.recipes),
  };
}

export function withoutMessage(state: ThreadState, messageId: string): ThreadState {
  return { ...state, messages: state.messages.filter(({ id }) => id !== messageId) };
}

export function chronological(state: ThreadState): readonly Message[] {
  return state.messages;
}

export function citedRecipes(state: ThreadState): readonly Recipe[] {
  return state.recipes;
}

function citationRow(message: Message, recipes: readonly Recipe[]): CitationRow | null {
  const { citation } = message;
  if (citation === null) return null;
  const recipe =
    citation.kind === 'recipe' ? recipes.find(({ id }) => id === citation.recipeId) : undefined;
  if (recipe === undefined) return { kind: 'unavailable' };
  return {
    kind: 'recipe',
    recipeId: recipe.id,
    title: recipe.title,
    imageUrl: recipe.imageUrl,
    category: recipe.category,
    minutesLabel: `${String(totalMinutes(recipe))} min`,
  };
}

export function toMessageRow(
  message: Message,
  correspondentName: string,
  nowMs: number,
  recipes: readonly Recipe[],
): MessageRow {
  const { id, body, fromViewer, sentAt } = message;
  return {
    id,
    author: fromViewer ? 'Vous' : correspondentName,
    body,
    fromViewer,
    sentAt,
    sentAgo: relativeTime(sentAt, nowMs),
    sentAtExact: exactDateTime(sentAt),
    citation: citationRow(message, recipes),
  };
}
