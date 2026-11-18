import { anUnreadCount } from '../testing/messages-http';
import { unreadBadge } from './unread-badge';

describe('unreadBadge', () => {
  it.each([
    ['aucun compte encore lu', null],
    ['aucun message non lu', anUnreadCount(0)],
  ])('ne montre aucune pastille pour %s', (_case, count) => {
    expect(unreadBadge(count)).toBeNull();
  });

  it.each([
    [anUnreadCount(1), { text: '1', label: ', 1 message non lu' }],
    [anUnreadCount(3), { text: '3', label: ', 3 messages non lus' }],
    [anUnreadCount(99), { text: '99', label: ', 99 messages non lus' }],
    [anUnreadCount(99, true), { text: '99+', label: ', plus de 99 messages non lus' }],
  ])('affiche %o en pastille avec son texte lu', (count, badge) => {
    expect(unreadBadge(count)).toEqual(badge);
  });
});
