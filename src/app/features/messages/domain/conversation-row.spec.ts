import { aConversationSummary } from '../testing/messages-http';
import { mergeConversationPages, toConversationRow } from './conversation-row';

const NOW = Date.parse('2026-11-17T09:00:30.000Z');

const conversation = (id: string, correspondentName: string) =>
  aConversationSummary({ id, correspondentName });

const CLEO = conversation('1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d', 'Cléo Durand');
const BOB = conversation('2e3d4c5b-6f7a-4b8c-9d0e-1f2a3b4c5d6e', 'Bob Martin');
const EVE = conversation('3f4e5d6c-7a8b-4c9d-8e1f-2a3b4c5d6e7f', 'Ève Petit');

describe('toConversationRow', () => {
  it('présente un message reçu non lu : correspondant, extrait, date relative et exacte, « Non lu »', () => {
    const summary = aConversationSummary({
      correspondentName: 'Cléo Durand',
      unread: true,
      lastMessage: {
        excerpt: 'À demain pour la tarte !',
        sentAt: '2026-11-17T08:55:30.000Z',
        fromViewer: false,
      },
    });

    expect(toConversationRow(summary, NOW)).toEqual({
      id: '1d2c3b4a-5e6f-4a7b-8c9d-0e1f2a3b4c5d',
      correspondentName: 'Cléo Durand',
      excerpt: 'À demain pour la tarte !',
      sentAt: '2026-11-17T08:55:30.000Z',
      sentAgo: 'il y a 5 minutes',
      sentAtExact: '17 novembre 2026 à 09:55',
      unreadLabel: 'Non lu',
    });
  });

  it('préfixe « Vous : » l’extrait de son propre message, sans libellé non lu une fois lu', () => {
    const summary = aConversationSummary({
      unread: false,
      lastMessage: {
        excerpt: 'Merci pour la recette',
        sentAt: '2026-11-16T09:00:30.000Z',
        fromViewer: true,
      },
    });

    expect(toConversationRow(summary, NOW)).toMatchObject({
      excerpt: 'Vous : Merci pour la recette',
      sentAgo: 'hier',
      sentAtExact: '16 novembre 2026 à 10:00',
      unreadLabel: null,
    });
  });

  it('garde « Non lu » quand le dernier message est le sien mais qu’un message reçu reste à lire', () => {
    const summary = aConversationSummary({
      unread: true,
      lastMessage: { excerpt: 'Bonne idée', fromViewer: true },
    });

    expect(toConversationRow(summary, NOW)).toMatchObject({
      excerpt: 'Vous : Bonne idée',
      unreadLabel: 'Non lu',
    });
  });
});

describe('mergeConversationPages', () => {
  it('ajoute la page suivante à la suite, dans l’ordre servi', () => {
    expect(mergeConversationPages([CLEO], [BOB, EVE])).toEqual([CLEO, BOB, EVE]);
  });

  it('ne montre qu’une fois une conversation déjà affichée qui revient dans la page suivante', () => {
    const cleoAgain = aConversationSummary({
      id: CLEO.id,
      correspondentName: 'Cléo Durand',
      lastMessage: { excerpt: 'Nouveau message' },
    });

    expect(mergeConversationPages([CLEO, BOB], [cleoAgain, EVE])).toEqual([CLEO, BOB, EVE]);
  });

  it('rend la première page telle quelle quand rien n’est encore affiché', () => {
    expect(mergeConversationPages([], [BOB, CLEO])).toEqual([BOB, CLEO]);
  });
});
