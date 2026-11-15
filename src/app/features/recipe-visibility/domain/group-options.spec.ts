import { aGroupSummary } from '../../groups/testing/groups-http';
import { toGroupOptions } from './group-options';

describe('toGroupOptions (groupes proposés dans « Visible par »)', () => {
  it('ne propose aucun groupe à qui n’en a aucun', () => {
    expect(toGroupOptions([])).toStrictEqual([]);
  });

  it('ne garde que l’identifiant et le nom du groupe', () => {
    const summary = aGroupSummary({
      id: '0b7d3c1a-5e6f-4a7b-9c8d-1e2f3a4b5c6d',
      name: 'Amis du jeudi',
      memberCount: 12,
      role: 'member',
    });

    expect(toGroupOptions([summary])).toStrictEqual([
      { id: '0b7d3c1a-5e6f-4a7b-9c8d-1e2f3a4b5c6d', name: 'Amis du jeudi' },
    ]);
  });

  it('trie les groupes par nom dans l’ordre alphabétique français, accents et casse compris', () => {
    const summaries = [
      aGroupSummary({ id: '1a2b3c4d-0000-4000-8000-000000000001', name: 'zèbres du parc' }),
      aGroupSummary({ id: '1a2b3c4d-0000-4000-8000-000000000002', name: 'Famille Martin' }),
      aGroupSummary({ id: '1a2b3c4d-0000-4000-8000-000000000003', name: 'Écoliers gourmands' }),
      aGroupSummary({ id: '1a2b3c4d-0000-4000-8000-000000000004', name: 'amis du jeudi' }),
    ];

    expect(toGroupOptions(summaries).map((option) => option.name)).toEqual([
      'amis du jeudi',
      'Écoliers gourmands',
      'Famille Martin',
      'zèbres du parc',
    ]);
  });

  it('laisse la liste reçue dans son ordre d’origine', () => {
    const summaries = [
      aGroupSummary({ id: '1a2b3c4d-0000-4000-8000-000000000001', name: 'Voisins' }),
      aGroupSummary({ id: '1a2b3c4d-0000-4000-8000-000000000002', name: 'Cousins' }),
    ];

    toGroupOptions(summaries);

    expect(summaries.map((summary) => summary.name)).toEqual(['Voisins', 'Cousins']);
  });
});
