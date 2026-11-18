import { TestBed } from '@angular/core/testing';
import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { assert, vi } from 'vitest';
import { asDialog } from '../../../../testing/dialog-polyfill';
import type { Message } from '../../../core/models/message.model';
import { toastStackOf } from '../../../core/notifications/testing/toast-stack';
import { Clock } from '../../../core/time/clock';
import {
  type ExpectedRequest,
  openAccountApp,
  startAccountApp,
} from '../../account/testing/account-app.harness';
import { refuse } from '../../auth/testing/auth-page.harness';
import { aSessionBody } from '../../auth/testing/session-body.builder';
import { AXE_OPTIONS, normalized } from '../../groups/testing/group-page.harness';
import {
  aMessage,
  isAnyMessageRemoval,
  isMessageSend,
  isThreadRead,
  unreadArrival,
} from './messages-http';

export const NOW = Date.parse('2026-11-17T09:00:30.000Z');
export const CLOCK = { provide: Clock, useValue: { now: () => NOW } };
export const ANA_SESSION = aSessionBody({ id: 'user-ana', name: 'Ana Lefèvre' });

export const CONVERSATION_ID = '1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
export const CONVERSATION_URL = `/messages/${CONVERSATION_ID}`;

export const SERVICE_DOWN = 'Erreur : Le service est indisponible. Réessayez plus tard.';
export const serverDown = refuse(500, {
  type: 'about:blank',
  title: 'Erreur interne',
  status: 500,
});
export const notFound = refuse(404, {
  type: 'about:blank',
  title: 'Ressource introuvable',
  status: 404,
});
export const recipeUnavailable = refuse(422, {
  type: 'about:blank',
  title: 'Recette indisponible',
  status: 422,
  code: 'RECIPE_UNAVAILABLE',
});

/** Messages numérotés : `n` sert d'identifiant, de texte et d'ordre d'envoi (minutes avant 09:00). */
export const numbered = (n: number, overrides: Partial<Message> = {}): Message =>
  aMessage({
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    body: `Message n°${String(n)}`,
    sentAt: new Date(Date.parse('2026-11-17T09:00:00.000Z') - (1000 - n) * 60_000).toISOString(),
    ...overrides,
  });

/** Du plus récent au plus ancien, comme le serveur sert une page. */
export const newestFirst = (from: number, count: number): Message[] =>
  Array.from({ length: count }, (_, i) => numbered(from + count - 1 - i));

export const bodiesFrom = (from: number, count: number): string[] =>
  Array.from({ length: count }, (_, i) => `Message n°${String(from + i)}`);

export const axeViolations = async (root: HTMLElement): Promise<string[]> =>
  (await axe.run(root, AXE_OPTIONS)).violations.map(
    (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );

export const describedTexts = (element: HTMLElement): string[] =>
  (element.getAttribute('aria-describedby') ?? '')
    .split(/\s+/)
    .filter((id) => id !== '')
    .map((id) => document.getElementById(id)?.textContent.trim() ?? `#${id} absent`)
    .sort();

const MESSAGE_FIELD = 'Votre message';
export const CITE = 'Citer une recette';
export const REMOVE_CITATION = 'Retirer la recette';
export const REMOVE = 'Supprimer';
const CITED = /^Recette citée : /;
const AUTHORS = new Set(['Vous', 'Cléo Durand', 'Bob Martin']);

const ownText = (element: Element): string =>
  Array.from(element.childNodes)
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? '')
    .join('')
    .trim();

export const bodyOf = (item: HTMLElement): string =>
  Array.from(item.querySelectorAll('*'))
    .filter((element) => element.closest('time, button') === null)
    .map(ownText)
    .filter((text) => text !== '' && !AUTHORS.has(text))
    .join(' ');

const labelOf = (control: HTMLElement): string => {
  const label =
    control.closest('label') ??
    (control.id === '' ? null : document.querySelector(`label[for="${control.id}"]`));
  return label === null ? '' : label.textContent.replace(/\s+/g, ' ').trim();
};

const withConversation = <T extends Awaited<ReturnType<typeof startAccountApp>>>(app: T) => {
  const regions = () => app.main().queryAllByRole('region');
  const region = () => {
    const [only, ...others] = regions();
    assert(only !== undefined && others.length === 0, 'une seule région attendue dans main');
    return only;
  };
  const section = () => within(region());
  const thread = () => section().queryByRole('list', { name: 'Messages' });
  const items = () => {
    const list = thread();
    return list === null ? [] : within(list).queryAllByRole('listitem');
  };
  // Texte de chaque message dans l'ordre affiché : nœuds texte directs, hors auteur et date.
  const bodies = () => items().map(bodyOf);
  const field = () => {
    const element = section().getByRole('textbox', { name: MESSAGE_FIELD });
    assert(element instanceof HTMLTextAreaElement, 'zone de texte attendue');
    return element;
  };
  const queryField = () => section().queryByRole('textbox', { name: MESSAGE_FIELD });
  const sendButton = () => section().getByRole('button', { name: 'Envoyer' });
  const olderButton = () =>
    section().queryByRole('button', { name: 'Afficher les messages précédents' });
  const draft = async (text: string) => {
    await userEvent.click(field());
    await userEvent.paste(text);
  };
  const sends = () => {
    TestBed.tick();
    return app.httpMock.match(isMessageSend(CONVERSATION_ID));
  };
  const nextSend = () => app.pending(isMessageSend(CONVERSATION_ID));
  const loadOlder = async (cursor: string) => {
    const button = olderButton();
    assert(button !== null, 'bouton « Afficher les messages précédents » attendu');
    await userEvent.click(button);
    return app.pending(isThreadRead(CONVERSATION_ID, cursor));
  };
  const shown = (count: number) =>
    vi.waitFor(() => {
      TestBed.tick();
      if (items().length !== count) throw new Error(`${String(count)} messages attendus`);
    });
  const toasts = (): string[] => {
    const list = toastStackOf(app.root).queryByRole('list', { name: 'Notifications' });
    return list === null ? [] : within(list).getAllByRole('listitem').map(normalized);
  };
  const citeButton = () => section().queryByRole('button', { name: CITE });
  const removeCitationButton = () => section().queryByRole('button', { name: REMOVE_CITATION });
  // Puce du brouillon : un seul élément porte « Recette citée : {titre} » en nœuds texte directs.
  const citedChip = (): string | null => {
    const [only, ...others] = section().queryAllByText(CITED);
    assert(others.length === 0, 'une seule puce de citation attendue');
    return only === undefined ? null : ownText(only).replace(/\s+/g, ' ');
  };
  const pickers = () => app.view.queryAllByRole('dialog', { name: CITE });
  const picker = () => {
    const [only, ...others] = pickers();
    assert(
      only !== undefined && others.length === 0,
      'un seul dialogue « Citer une recette » attendu',
    );
    return asDialog(only);
  };
  const openPicker = async () => {
    const button = citeButton();
    assert(button !== null, `bouton « ${CITE} » attendu`);
    await userEvent.click(button);
    await vi.waitFor(() => {
      TestBed.tick();
      if (pickers().length !== 1) throw new Error('dialogue « Citer une recette » attendu');
    });
    await app.settle();
    return { opener: button, dialog: picker() };
  };
  const searchField = () =>
    within(picker()).getByRole('searchbox', { name: 'Rechercher une recette' });
  const choices = () => within(picker()).queryAllByRole('radio');
  const choiceNames = () => choices().map(labelOf);
  const search = async (text: string) => {
    await userEvent.clear(searchField());
    if (text !== '') await userEvent.type(searchField(), text);
    TestBed.tick();
  };
  const confirmCitation = async () => {
    await userEvent.click(within(picker()).getByRole('button', { name: 'Citer' }));
    await app.settle();
  };
  const cite = async (title: string) => {
    await openPicker();
    await userEvent.click(within(picker()).getByRole('radio', { name: title }));
    await confirmCitation();
  };
  // Bouton « Supprimer » du message dont le texte le décrit, `null` s'il n'y en a pas.
  const removeButton = (body: string) =>
    section().queryByRole('button', { name: REMOVE, description: body });
  const removeButtonsPerItem = () =>
    items().map((item) => within(item).queryAllByRole('button', { name: REMOVE }).length);
  const confirmations = () => app.view.queryAllByRole('alertdialog');
  const askToRemove = async (body: string) => {
    const opener = removeButton(body);
    assert(opener !== null, `bouton « ${REMOVE} » attendu pour « ${body} »`);
    await userEvent.click(opener);
    await app.settle();
    const dialog = asDialog(app.view.getByRole('alertdialog'));
    return { opener, dialog, inside: within(dialog) };
  };
  const removals = () => {
    TestBed.tick();
    return app.httpMock.match(isAnyMessageRemoval);
  };
  // Lien du menu portant exactement ce nom accessible (pastille comprise), `null` sinon.
  const messagesLink = (name: string) =>
    within(app.view.getByRole('banner')).queryByRole('link', { name });
  return {
    ...app,
    regions,
    region,
    section,
    thread,
    items,
    bodies,
    field,
    queryField,
    sendButton,
    olderButton,
    draft,
    sends,
    nextSend,
    loadOlder,
    shown,
    toasts,
    messagesLink,
    citeButton,
    removeCitationButton,
    citedChip,
    pickers,
    picker,
    openPicker,
    searchField,
    choices,
    choiceNames,
    search,
    confirmCitation,
    cite,
    removeButton,
    removeButtonsPerItem,
    confirmations,
    askToRemove,
    removals,
  };
};

export type ConversationApp = Awaited<ReturnType<typeof openConversationAt>>;

/** Pastille servie d'abord (0 par défaut), puis les requêtes d'arrivée dans l'ordre donné. */
export const openConversationAt = async (
  url: string,
  onArrival: readonly ExpectedRequest[],
  unread = 0,
) =>
  withConversation(
    await openAccountApp(url, ANA_SESSION, [unreadArrival(unread), ...onArrival], [CLOCK]),
  );

export const openConversation = (onArrival: readonly ExpectedRequest[], unread = 0) =>
  openConversationAt(CONVERSATION_URL, onArrival, unread);

export const startConversation = async (url: string = CONVERSATION_URL) =>
  withConversation(await startAccountApp(url, ANA_SESSION, [CLOCK]));
