import { aGroupDetail, aGroupMember } from '../testing/groups-http';
import {
  groupDeletionRequest,
  leaveRequest,
  linkReplacementRequest,
  linkRevocationRequest,
  memberRemovalRequest,
} from './group-confirmations';

const ana = (isViewer: boolean) =>
  aGroupMember({ id: 'user-ana', name: 'Ana Lefèvre', role: 'owner', isViewer });
const bob = (isViewer: boolean) =>
  aGroupMember({ id: 'user-bob', name: 'Bob Martin', role: 'member', isViewer });
const cleo = (isViewer: boolean) =>
  aGroupMember({ id: 'user-cleo', name: 'Cléo Durand', role: 'member', isViewer });

describe('leaveRequest (quitter un groupe)', () => {
  it('prévient un membre qu’il n’aura plus accès au groupe', () => {
    const detail = aGroupDetail({
      viewerRole: 'member',
      name: 'Amis du jeudi',
      members: [ana(false), bob(false), cleo(true)],
    });

    expect(leaveRequest(detail)).toEqual({
      title: 'Quitter « Amis du jeudi » ?',
      message: 'Vous n’y aurez plus accès.',
      confirmLabel: 'Quitter',
    });
  });

  it.each([
    [[ana(true), bob(false), cleo(false)], 'Bob Martin'],
    [[ana(true), cleo(false), bob(false)], 'Cléo Durand'],
  ])(
    'annonce à la propriétaire qui part le membre le plus ancien qui lui succède',
    (members, heir) => {
      const detail = aGroupDetail({ viewerRole: 'owner', name: 'Famille Martin', members });

      expect(leaveRequest(detail)).toEqual({
        title: 'Quitter « Famille Martin » ?',
        message: `La propriété passera à ${heir}.`,
        confirmLabel: 'Quitter',
      });
    },
  );

  it('prévient la dernière membre que le groupe sera supprimé', () => {
    const detail = aGroupDetail({
      viewerRole: 'owner',
      name: 'Carnet d’Ana',
      members: [ana(true)],
    });

    expect(leaveRequest(detail)).toEqual({
      title: 'Quitter « Carnet d’Ana » ?',
      message: 'Vous êtes le dernier membre : le groupe sera supprimé.',
      confirmLabel: 'Quitter',
    });
  });
});

describe('memberRemovalRequest (retirer un membre)', () => {
  it.each(['Bob Martin', 'Cléo Durand'])('nomme %s et confirme par Retirer', (name) => {
    expect(memberRemovalRequest(name)).toEqual({
      title: `Retirer ${name} du groupe ?`,
      message: 'Cette personne n’aura plus accès au groupe.',
      confirmLabel: 'Retirer',
    });
  });
});

describe('groupDeletionRequest (supprimer un groupe)', () => {
  it.each(['Famille Martin', 'Amis du jeudi'])(
    'nomme « %s » et prévient que ses membres en perdront l’accès',
    (name) => {
      expect(groupDeletionRequest(name)).toEqual({
        title: `Supprimer « ${name} » ?`,
        message: 'Ses membres en perdront l’accès. Cette action est définitive.',
        confirmLabel: 'Supprimer',
      });
    },
  );
});

describe('linkReplacementRequest (remplacer le lien d’invitation)', () => {
  it('prévient que le lien actuel cessera de fonctionner et confirme par Remplacer le lien', () => {
    expect(linkReplacementRequest()).toEqual({
      title: 'Remplacer le lien d’invitation ?',
      message: 'Le lien actuel cessera de fonctionner.',
      confirmLabel: 'Remplacer le lien',
    });
  });
});

describe('linkRevocationRequest (révoquer le lien d’invitation)', () => {
  it('prévient que le lien actuel cessera de fonctionner et confirme par Révoquer', () => {
    expect(linkRevocationRequest()).toEqual({
      title: 'Révoquer le lien d’invitation ?',
      message: 'Le lien actuel cessera de fonctionner.',
      confirmLabel: 'Révoquer',
    });
  });
});
