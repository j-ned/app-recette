import { within } from '@testing-library/angular';
import userEvent from '@testing-library/user-event';
import type { GroupDetail } from '../../../core/models/group.model';
import { toastStackOf } from '../../../core/notifications/testing/toast-stack';
import { openAccountApp } from '../../account/testing/account-app.harness';
import { refuse } from '../../auth/testing/auth-page.harness';
import { aSessionBody } from '../../auth/testing/session-body.builder';
import { asDialog } from '../../../../testing/dialog-polyfill';
import {
  type ActiveInvitationBody,
  type GroupMemberBody,
  aGroupDetail,
  aGroupMember,
  isGroupRead,
  serveJson,
} from './groups-http';

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
// jsdom ne calcule pas le contraste : règle coupée ici, vérifiée au navigateur.
export const AXE_OPTIONS = {
  runOnly: { type: 'tag', values: WCAG_22_AA },
  rules: { 'color-contrast': { enabled: false } },
} as const;

export const GROUP_ID = '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d';
export const GROUP_URL = `/groupes/${GROUP_ID}`;

export const ANA = {
  id: 'user-ana',
  name: 'Ana Lefèvre',
  role: 'owner',
  joinedAt: '2026-10-03T08:00:00.000Z',
} as const;
export const BOB = {
  id: 'user-bob',
  name: 'Bob Martin',
  role: 'member',
  joinedAt: '2026-11-01T10:00:00.000Z',
} as const;
export const CLEO = {
  id: 'user-cleo',
  name: 'Cléo Durand',
  role: 'member',
  joinedAt: '2026-11-14T23:30:00.000Z',
} as const;
export type Person = typeof ANA | typeof BOB | typeof CLEO;

export const ANA_SESSION = aSessionBody({ id: ANA.id, name: ANA.name });
export const BOB_SESSION = aSessionBody({ id: BOB.id, name: BOB.name });

export const familleSeenBy = (
  viewer: Person,
  people: readonly Person[] = [ANA, BOB, CLEO],
  invitation: ActiveInvitationBody | null = null,
) =>
  aGroupDetail({
    viewerRole: viewer.role,
    id: GROUP_ID,
    name: 'Famille Martin',
    description: 'Les recettes du dimanche',
    members: people.map((person): GroupMemberBody =>
      aGroupMember({ ...person, isViewer: person.id === viewer.id }),
    ),
    invitation,
  });

export const notFound = refuse(404, {
  type: 'about:blank',
  title: 'Ressource introuvable',
  status: 404,
});

export const normalized = (element: Element): string =>
  element.textContent.replace(/\s+/g, ' ').trim();
export const compact = (text: string): string => text.replace(/\s+/g, '');

export const openGroup = async (detail: GroupDetail, session: object = ANA_SESSION) => {
  const app = await openAccountApp(GROUP_URL, session, [
    { request: isGroupRead(GROUP_ID), reply: serveJson(detail) },
  ]);
  const rows = () => within(app.main().getByRole('list')).getAllByRole('listitem');
  const rowTexts = () => rows().map((row) => compact(row.textContent));
  const toasts = (): string[] => {
    const list = toastStackOf(app.root).queryByRole('list', { name: 'Notifications' });
    return list === null ? [] : within(list).getAllByRole('listitem').map(normalized);
  };
  const confirmations = () => app.view.queryAllByRole('alertdialog');
  const leaveButton = () => app.main().getByRole('button', { name: 'Quitter le groupe' });
  const removeButton = (name: string) =>
    app.main().getByRole('button', { name: 'Retirer', description: name });
  const confirmation = async (opener: HTMLElement) => {
    await userEvent.click(opener);
    await app.settle();
    const dialog = asDialog(app.view.getByRole('alertdialog'));
    return { opener, dialog, inside: within(dialog) };
  };
  const askToLeave = () => confirmation(leaveButton());
  const askToRemove = (name: string) => confirmation(removeButton(name));
  return {
    ...app,
    rows,
    rowTexts,
    toasts,
    confirmations,
    confirmation,
    leaveButton,
    removeButton,
    askToLeave,
    askToRemove,
  };
};
