import type { NoticeMessage } from '../../../core/notifications/notice';

export function signedInNotice(name: string | null): NoticeMessage {
  const shownName = name?.trim() ?? '';
  return {
    kind: 'success',
    text:
      shownName === ''
        ? 'Connexion réussie. Bienvenue !'
        : `Connexion réussie. Bienvenue, ${shownName} !`,
  };
}
