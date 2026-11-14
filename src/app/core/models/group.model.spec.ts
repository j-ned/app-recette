import {
  CreateGroupSchema,
  GROUP_DESCRIPTION_MAX,
  GROUP_MAX_MEMBERS,
  GROUP_NAME_MAX,
  GroupDescriptionSchema,
  GroupDetailSchema,
  GroupNameSchema,
  GroupRoleSchema,
  GroupSummarySchema,
  LeftGroupSchema,
  MAX_GROUPS_PER_USER,
  UpdateGroupSchema,
} from './group.model';

describe('Plafonds des groupes', () => {
  it('fixe 30 membres par groupe, 10 groupes par personne, 60 caractères de nom et 280 de description', () => {
    expect({
      GROUP_MAX_MEMBERS,
      MAX_GROUPS_PER_USER,
      GROUP_NAME_MAX,
      GROUP_DESCRIPTION_MAX,
    }).toEqual({
      GROUP_MAX_MEMBERS: 30,
      MAX_GROUPS_PER_USER: 10,
      GROUP_NAME_MAX: 60,
      GROUP_DESCRIPTION_MAX: 280,
    });
  });
});

describe('GroupNameSchema (nom d’un groupe)', () => {
  it('rogne les espaces qui entourent le nom', () => {
    expect(GroupNameSchema.parse('  Famille Martin  ')).toBe('Famille Martin');
  });

  it('accepte un nom de 60 caractères', () => {
    expect(GroupNameSchema.parse('é'.repeat(60))).toBe('é'.repeat(60));
  });

  it.each([
    ['un nom vide', ''],
    ['un nom fait d’espaces', '   '],
    ['un nom de 61 caractères', 'é'.repeat(61)],
    ['un saut de ligne au milieu', 'Famille\nMartin'],
    ['un saut de ligne en bord, avant rognage', 'Famille Martin\n'],
    ['une tabulation', 'Famille\tMartin'],
    ['un caractère NUL', 'Famille\u0000Martin'],
  ])('refuse %s', (_case, name) => {
    expect(GroupNameSchema.safeParse(name).success).toBe(false);
  });
});

describe('GroupDescriptionSchema (description d’un groupe)', () => {
  it('rogne les espaces qui entourent la description', () => {
    expect(GroupDescriptionSchema.parse('  Les recettes du dimanche  ')).toBe(
      'Les recettes du dimanche',
    );
  });

  it.each([
    ['vide', ''],
    ['faite d’espaces', '   '],
  ])('rend absente une description %s', (_case, description) => {
    expect(GroupDescriptionSchema.parse(description)).toBeNull();
  });

  it('accepte une description de 280 caractères', () => {
    expect(GroupDescriptionSchema.parse('é'.repeat(280))).toBe('é'.repeat(280));
  });

  it.each([
    ['une description de 281 caractères', 'é'.repeat(281)],
    ['un saut de ligne', 'Ligne une\nLigne deux'],
    ['un caractère NUL', 'Bon\u0000appétit'],
  ])('refuse %s', (_case, description) => {
    expect(GroupDescriptionSchema.safeParse(description).success).toBe(false);
  });
});

describe('CreateGroupSchema (création d’un groupe)', () => {
  it('rend le nom rogné et une description vide absente', () => {
    expect(CreateGroupSchema.parse({ name: ' Famille Martin ', description: '' })).toEqual({
      name: 'Famille Martin',
      description: null,
    });
  });

  it('accepte une description absente déclarée nulle', () => {
    expect(CreateGroupSchema.parse({ name: 'Famille Martin', description: null })).toEqual({
      name: 'Famille Martin',
      description: null,
    });
  });

  it('ne garde aucun champ hors du nom et de la description', () => {
    expect(
      CreateGroupSchema.parse({
        name: 'Famille Martin',
        description: 'Les recettes du dimanche',
        ownerId: 'user-bob',
      }),
    ).toEqual({ name: 'Famille Martin', description: 'Les recettes du dimanche' });
  });

  it.each([
    ['sans nom', { description: null }],
    ['un nom vide', { name: '', description: null }],
    ['une description trop longue', { name: 'Famille Martin', description: 'é'.repeat(281) }],
  ])('refuse une création %s', (_case, input) => {
    expect(CreateGroupSchema.safeParse(input).success).toBe(false);
  });
});

describe('GroupRoleSchema (rôle dans un groupe)', () => {
  it.each(['owner', 'member'])('accepte le rôle %s', (role) => {
    expect(GroupRoleSchema.parse(role)).toBe(role);
  });

  it.each(['admin', 'Owner', ''])('refuse le rôle « %s »', (role) => {
    expect(GroupRoleSchema.safeParse(role).success).toBe(false);
  });
});

const summary = {
  id: '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d',
  name: 'Famille Martin',
  memberCount: 3,
  role: 'member',
};

describe('GroupSummarySchema (groupe de la liste « Mes groupes »)', () => {
  it.each([1, 30])('accepte un groupe de %i membres', (memberCount) => {
    expect(GroupSummarySchema.parse({ ...summary, memberCount })).toEqual({
      ...summary,
      memberCount,
    });
  });

  it.each([
    ['sans membre', { ...summary, memberCount: 0 }],
    ['de 31 membres', { ...summary, memberCount: 31 }],
    ['d’un nombre de membres non entier', { ...summary, memberCount: 2.5 }],
    ['sans rôle', { ...summary, role: undefined }],
  ])('refuse un groupe %s', (_case, group) => {
    expect(GroupSummarySchema.safeParse(group).success).toBe(false);
  });
});

const ana = {
  id: 'user-ana',
  name: 'Ana',
  role: 'owner',
  joinedAt: '2026-11-14T09:30:00.000Z',
  isViewer: false,
};
const bob = {
  id: 'user-bob',
  name: 'Bob',
  role: 'member',
  joinedAt: '2026-11-14T10:00:00.000Z',
  isViewer: true,
};
const common = {
  id: '6f1c2b9e-3d4a-4f5b-8c7d-0e1f2a3b4c5d',
  name: 'Famille Martin',
  description: 'Les recettes du dimanche',
  members: [ana, bob],
};

describe('GroupDetailSchema (page d’un groupe)', () => {
  it.each([
    ['sans lien actif', null],
    ['avec un lien actif', { expiresAt: '2026-11-21T09:30:00.000Z' }],
  ])('rend à la propriétaire le détail %s', (_case, invitation) => {
    const detail = { ...common, viewerRole: 'owner', invitation };

    expect(GroupDetailSchema.parse(detail)).toEqual(detail);
  });

  it('rend à un membre le détail sans aucun champ de lien', () => {
    const parsed = GroupDetailSchema.parse({
      ...common,
      viewerRole: 'member',
      invitation: { expiresAt: '2026-11-21T09:30:00.000Z' },
    });

    expect(parsed).toEqual({ ...common, viewerRole: 'member' });
  });

  it('accepte une description absente', () => {
    const detail = { ...common, description: null, viewerRole: 'member' };

    expect(GroupDetailSchema.parse(detail)).toEqual(detail);
  });

  it.each([
    ['un rôle de lecteur inconnu', { ...common, viewerRole: 'admin', invitation: null }],
    ['une propriétaire sans champ de lien', { ...common, viewerRole: 'owner' }],
    [
      'une date d’arrivée invalide',
      { ...common, viewerRole: 'member', members: [{ ...ana, joinedAt: 'hier' }] },
    ],
    [
      'un membre sans marque de lecteur',
      { ...common, viewerRole: 'member', members: [{ ...bob, isViewer: undefined }] },
    ],
    [
      '31 membres',
      { ...common, viewerRole: 'member', members: Array.from({ length: 31 }, () => bob) },
    ],
  ])('refuse un détail avec %s', (_case, detail) => {
    expect(GroupDetailSchema.safeParse(detail).success).toBe(false);
  });
});

describe('UpdateGroupSchema (modification d’un groupe)', () => {
  it('rend le seul nom, rogné', () => {
    expect(UpdateGroupSchema.parse({ name: '  Famille Martin  ' })).toEqual({
      name: 'Famille Martin',
    });
  });

  it('rend une description vidée absente', () => {
    expect(UpdateGroupSchema.parse({ description: '  ' })).toEqual({ description: null });
  });

  it('ne garde aucun champ hors du nom et de la description', () => {
    expect(UpdateGroupSchema.parse({ name: 'Famille Martin', ownerId: 'user-bob' })).toEqual({
      name: 'Famille Martin',
    });
  });

  it.each([
    ['vide', {}],
    ['sans champ connu', { ownerId: 'user-bob' }],
    ['au nom de 61 caractères', { name: 'a'.repeat(61) }],
    ['au nom sur deux lignes', { name: 'Famille\nMartin' }],
    ['à la description de 281 caractères', { description: 'a'.repeat(281) }],
  ])('refuse une modification %s', (_case, patch) => {
    expect(UpdateGroupSchema.safeParse(patch).success).toBe(false);
  });
});

describe('LeftGroupSchema (issue d’un départ)', () => {
  it.each(['left', 'group-deleted'])('accepte l’issue %s', (outcome) => {
    expect(LeftGroupSchema.parse({ outcome })).toEqual({ outcome });
  });

  it.each([['transferred'], [''], [undefined]])('refuse l’issue %s', (outcome) => {
    expect(LeftGroupSchema.safeParse({ outcome }).success).toBe(false);
  });
});
