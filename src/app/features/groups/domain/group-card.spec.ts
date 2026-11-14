import { aGroupSummary } from '../testing/groups-http';
import { toGroupCard } from './group-card';

describe('toGroupCard (carte de « Mes groupes »)', () => {
  it('rend l’identifiant, le nom, le nombre de membres, le rôle et le lien vers la page du groupe', () => {
    const summary = aGroupSummary({
      id: '0b7d3c1a-5e6f-4a7b-9c8d-1e2f3a4b5c6d',
      name: 'Amis du jeudi',
      memberCount: 12,
      role: 'member',
    });

    expect(toGroupCard(summary)).toEqual({
      id: '0b7d3c1a-5e6f-4a7b-9c8d-1e2f3a4b5c6d',
      name: 'Amis du jeudi',
      membersLabel: '12 membres',
      roleLabel: 'Membre',
      link: '/groupes/0b7d3c1a-5e6f-4a7b-9c8d-1e2f3a4b5c6d',
    });
  });

  it.each([
    [1, '1 membre'],
    [2, '2 membres'],
    [30, '30 membres'],
  ])('compte %i membre(s) en « %s »', (memberCount, membersLabel) => {
    expect(toGroupCard(aGroupSummary({ memberCount })).membersLabel).toBe(membersLabel);
  });

  it.each([
    ['owner', 'Propriétaire'],
    ['member', 'Membre'],
  ] as const)('nomme le rôle %s « %s »', (role, roleLabel) => {
    expect(toGroupCard(aGroupSummary({ role })).roleLabel).toBe(roleLabel);
  });
});
