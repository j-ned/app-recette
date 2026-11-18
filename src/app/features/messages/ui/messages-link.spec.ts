import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { spriteIconsIn } from '../../../shared/ui/icon/testing/sprite-icons';
import { openAccountApp } from '../../account/testing/account-app.harness';
import { aSessionBody } from '../../auth/testing/session-body.builder';
import { AXE_OPTIONS, normalized, recordRequests } from '../../groups/testing/group-page.harness';
import {
  conversationsArrival,
  isUnreadMessagesRead,
  unreadArrival,
} from '../testing/messages-http';

const SIGN_OUT = { method: 'POST', url: '/api/auth/sign-out' };
const ANA_SESSION = aSessionBody({ id: 'user-ana', name: 'Ana Lefèvre' });

// Pastille : textes visibles marqués aria-hidden, hors icône.
const badgeTextsIn = (link: HTMLElement): string[] =>
  Array.from(link.querySelectorAll('[aria-hidden="true"]'))
    .map(normalized)
    .filter((text) => text !== '');

const openMenu = async (unread: number, more = false) => {
  const app = await openAccountApp('/compte/informations', ANA_SESSION, [
    unreadArrival(unread, more),
  ]);
  const banner = () => within(app.view.getByRole('banner'));
  const messagesLink = () => banner().getByRole('link', { name: /^Messages/ });
  return { ...app, banner, messagesLink };
};

describe('MessagesLink — lien « Messages » du menu', () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it.each([
    [1, false, ['1'], 'Messages, 1 message non lu'],
    [3, false, ['3'], 'Messages, 3 messages non lus'],
    [99, false, ['99'], 'Messages, 99 messages non lus'],
    [99, true, ['99+'], 'Messages, plus de 99 messages non lus'],
  ])(
    'montre %i non lus (au-delà : %s) en pastille, nom accessible complet',
    async (count, more, badge, name) => {
      const { banner, messagesLink } = await openMenu(count, more);

      expect(badgeTextsIn(messagesLink())).toEqual(badge);
      expect(banner().getByRole('link', { name })).toBe(messagesLink());
    },
  );

  it('masque la pastille quand aucun message n’est à lire', async () => {
    const { banner, messagesLink } = await openMenu(0);

    expect(badgeTextsIn(messagesLink())).toEqual([]);
    expect(banner().getByRole('link', { name: 'Messages' })).toBe(messagesLink());
  });

  it('mène à /messages, avec une icône décorative, placé avant le lien du compte', async () => {
    const { banner, messagesLink } = await openMenu(3);
    const account = banner().getByRole('link', { name: 'Mon compte, Ana Lefèvre' });

    expect(messagesLink().getAttribute('href')).toBe('/messages');
    expect(spriteIconsIn(messagesLink())).toEqual(['chat-circle']);
    expect(
      Array.from(messagesLink().querySelectorAll('svg')).map((svg) =>
        svg.getAttribute('aria-hidden'),
      ),
    ).toEqual(['true']);
    expect(messagesLink().compareDocumentPosition(account) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it('n’annonce pas le compte dans une région live', async () => {
    const { messagesLink } = await openMenu(3);

    expect(messagesLink().closest('[aria-live]')).toBeNull();
    expect(messagesLink().querySelectorAll('[aria-live], [role="status"]')).toHaveLength(0);
  });

  it('ouvre la page Messages au clic', async () => {
    const app = await openMenu(3);

    await userEvent.click(app.messagesLink());
    await app.respond(conversationsArrival([]));

    expect(app.router.url).toBe('/messages');
    expect(app.main().getByRole('heading', { level: 1, name: 'Messages' })).toBeTruthy();
  });

  it('ne propose pas Messages à un visiteur et ne lit aucun compte pour lui', async () => {
    const log = recordRequests();
    const app = await openAccountApp('/', null, [], [log.provider]);

    expect(
      within(app.view.getByRole('banner')).queryByRole('link', { name: /^Messages/ }),
    ).toBeNull();
    expect(log.sent().filter(isUnreadMessagesRead)).toEqual([]);
  });

  it('retire le lien et sa pastille à la déconnexion', async () => {
    const app = await openMenu(3);

    await userEvent.click(app.banner().getByRole('button', { name: 'Se déconnecter' }));
    await app.respond({
      request: SIGN_OUT,
      reply: (req) => {
        req.flush({ success: true });
      },
    });

    expect(app.banner().getByRole('link', { name: 'Se connecter' })).toBeTruthy();
    expect(app.banner().queryByRole('link', { name: /^Messages/ })).toBeNull();
  });

  it('n’a aucune violation axe, pastille affichée', async () => {
    const { root, messagesLink } = await openMenu(99, true);

    const results = await axe.run(root, AXE_OPTIONS);

    expect(badgeTextsIn(messagesLink())).toEqual(['99+']);
    expect(
      results.violations.map(
        (v) => `${v.id} : ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
      ),
    ).toEqual([]);
  });
});
