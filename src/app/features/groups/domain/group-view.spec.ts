import { aGroupDetail, aGroupMember } from '../testing/groups-http';
import { invitationStatus, successorOf, toGroupView, toMemberRow } from './group-view';

const ANA_FIELDS = {
  id: 'user-ana',
  name: 'Ana Lefèvre',
  role: 'owner',
  joinedAt: '2026-10-03T08:00:00.000Z',
  isViewer: false,
} as const;
const ZOE_FIELDS = {
  id: 'user-zoe',
  name: 'Zoé Arnaud',
  role: 'member',
  joinedAt: '2026-11-01T10:00:00.000Z',
  isViewer: false,
} as const;
const BOB_FIELDS = {
  id: 'user-bob',
  name: 'Bob Martin',
  role: 'member',
  joinedAt: '2026-11-14T23:30:00.000Z',
  isViewer: false,
} as const;
const ANA = aGroupMember(ANA_FIELDS);
const ZOE = aGroupMember(ZOE_FIELDS);
const BOB = aGroupMember(BOB_FIELDS);

describe('toMemberRow (ligne de la liste des membres)', () => {
  it('rend l’identifiant, le nom, le lecteur, le rôle et la date d’arrivée', () => {
    expect(toMemberRow(aGroupMember({ ...ANA_FIELDS, isViewer: true }), 'owner')).toEqual({
      id: 'user-ana',
      name: 'Ana Lefèvre',
      isViewer: true,
      roleLabel: 'Propriétaire',
      joinedLabel: 'Membre depuis le 3 octobre 2026',
      removable: false,
      canWrite: false,
    });
  });

  it.each([
    ['à un autre membre', 'member', false, true],
    ['à la propriétaire', 'owner', false, true],
    ['à soi-même', 'member', true, false],
  ] as const)(
    'propose d’écrire %s (rôle %s, lecteur : %s)',
    (_target, role, isViewer, canWrite) => {
      expect(toMemberRow(aGroupMember({ role, isViewer }), 'member')).toEqual(
        expect.objectContaining({ canWrite }),
      );
    },
  );

  it('nomme le rôle de membre « Membre »', () => {
    expect(toMemberRow(BOB, 'member').roleLabel).toBe('Membre');
  });

  it.each([
    ['2026-11-14T22:59:59.999Z', 'Membre depuis le 14 novembre 2026'],
    ['2026-11-14T23:00:00.000Z', 'Membre depuis le 15 novembre 2026'],
    ['2026-06-30T21:59:59.999Z', 'Membre depuis le 30 juin 2026'],
    ['2026-06-30T22:00:00.000Z', 'Membre depuis le 1 juillet 2026'],
  ])('date l’arrivée du %s à l’heure de Paris', (joinedAt, joinedLabel) => {
    expect(toMemberRow(aGroupMember({ joinedAt }), 'owner').joinedLabel).toBe(joinedLabel);
  });

  it.each([
    ['la propriétaire', 'owner', 'un membre', 'member', false, true],
    ['la propriétaire', 'owner', 'elle-même', 'owner', true, false],
    ['un membre', 'member', 'un autre membre', 'member', false, false],
    ['un membre', 'member', 'lui-même', 'member', true, false],
    ['un membre', 'member', 'la propriétaire', 'owner', false, false],
  ] as const)(
    'quand %s regarde %s, Retirer est proposé : %s',
    (_viewer, viewerRole, _target, role, isViewer, removable) => {
      expect(toMemberRow(aGroupMember({ role, isViewer }), viewerRole).removable).toBe(removable);
    },
  );
});

describe('toGroupView (page d’un groupe)', () => {
  it('rend l’identifiant, le nom, la description et le titre de la liste des membres', () => {
    const view = toGroupView(
      aGroupDetail({
        id: '0b7d3c1a-5e6f-4a7b-9c8d-1e2f3a4b5c6d',
        name: 'Amis du jeudi',
        description: 'Un plat chacun',
        members: [ANA, ZOE, BOB],
      }),
    );

    expect([view.id, view.name, view.description, view.membersHeading]).toEqual([
      '0b7d3c1a-5e6f-4a7b-9c8d-1e2f3a4b5c6d',
      'Amis du jeudi',
      'Un plat chacun',
      'Membres (3 sur 30)',
    ]);
  });

  it('garde une description absente', () => {
    expect(toGroupView(aGroupDetail({ description: null })).description).toBeNull();
  });

  it('compte un membre seul sur 30', () => {
    expect(toGroupView(aGroupDetail({ members: [ANA] })).membersHeading).toBe('Membres (1 sur 30)');
  });

  it('garde les membres dans l’ordre reçu et propose Retirer à la propriétaire, sauf sur elle-même', () => {
    const view = toGroupView(
      aGroupDetail({
        viewerRole: 'owner',
        members: [aGroupMember({ ...ANA_FIELDS, isViewer: true }), ZOE, BOB],
      }),
    );

    expect(view.isOwner).toBe(true);
    expect(view.members.map((row) => [row.name, row.isViewer, row.removable])).toEqual([
      ['Ana Lefèvre', true, false],
      ['Zoé Arnaud', false, true],
      ['Bob Martin', false, true],
    ]);
  });

  it('ne propose Retirer sur personne à un membre', () => {
    const view = toGroupView(
      aGroupDetail({
        viewerRole: 'member',
        members: [ANA, ZOE, aGroupMember({ ...BOB_FIELDS, isViewer: true })],
      }),
    );

    expect(view.isOwner).toBe(false);
    expect(view.members.map((row) => [row.name, row.isViewer, row.removable])).toEqual([
      ['Ana Lefèvre', false, false],
      ['Zoé Arnaud', false, false],
      ['Bob Martin', true, false],
    ]);
  });
});

describe('successorOf (membre qui recevrait la propriété)', () => {
  it('désigne le premier membre de la liste après la propriétaire qui part', () => {
    expect(successorOf([ANA, ZOE, BOB], 'user-ana')).toEqual(ZOE);
  });

  it('désigne le premier membre de la liste autre que le partant, même avant lui', () => {
    expect(successorOf([ZOE, ANA, BOB], 'user-ana')).toEqual(ZOE);
  });

  it('ne désigne personne quand le partant est seul', () => {
    expect(successorOf([ANA], 'user-ana')).toBeNull();
  });
});

describe('invitationStatus (lien d’invitation actif)', () => {
  it('ne dit rien quand aucun lien n’est actif', () => {
    expect(invitationStatus(null)).toBeNull();
  });

  it.each([
    ['2026-11-21T10:16:22.896Z', 'Un lien est actif jusqu’au 21 novembre 2026.'],
    ['2026-11-21T22:59:59.999Z', 'Un lien est actif jusqu’au 21 novembre 2026.'],
    ['2026-11-21T23:00:00.000Z', 'Un lien est actif jusqu’au 22 novembre 2026.'],
    ['2026-06-30T22:00:00.000Z', 'Un lien est actif jusqu’au 1 juillet 2026.'],
  ])('date le lien qui expire le %s à l’heure de Paris', (expiresAt, status) => {
    expect(invitationStatus({ expiresAt })).toBe(status);
  });
});
