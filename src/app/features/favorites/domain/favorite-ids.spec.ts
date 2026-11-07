import { parseFavoriteIds, toggleId } from './favorite-ids';

describe('toggleId', () => {
  it('ajoute en fin de liste une recette absente', () => {
    expect([...toggleId(new Set(['a', 'b']), 'c')]).toEqual(['a', 'b', 'c']);
  });

  it('retire une recette présente', () => {
    expect([...toggleId(new Set(['a', 'b', 'c']), 'b')]).toEqual(['a', 'c']);
  });

  it.each([
    { ids: [], id: 'a' },
    { ids: ['a'], id: 'a' },
    { ids: ['a', 'b'], id: 'c' },
    { ids: ['a', 'b', 'c'], id: 'b' },
  ])('revient à $ids après deux bascules de $id', ({ ids, id }) => {
    const original = new Set(ids);

    const twice = toggleId(toggleId(original, id), id);

    expect(new Set(twice)).toEqual(original);
  });

  it('laisse intacte la liste reçue', () => {
    const ids = new Set(['a']);

    const toggled = toggleId(ids, 'b');

    expect([...ids]).toEqual(['a']);
    expect(toggled).not.toBe(ids);
  });
});

describe('parseFavoriteIds', () => {
  it('lit les recettes enregistrées, sans doublon', () => {
    expect([...parseFavoriteIds('["tatin","curry","tatin"]')]).toEqual(['tatin', 'curry']);
  });

  it.each([
    { label: 'aucune valeur', raw: null },
    { label: 'une chaîne vide', raw: '' },
    { label: 'un JSON illisible', raw: '["tatin"' },
    { label: 'un objet', raw: '{"tatin":true}' },
    { label: 'une chaîne JSON', raw: '"tatin"' },
    { label: 'null en JSON', raw: 'null' },
    { label: 'un élément non textuel', raw: '["tatin",42]' },
    { label: 'un élément objet', raw: '["tatin",{"id":"curry"}]' },
    { label: 'un identifiant vide', raw: '["tatin",""]' },
  ])('ne retient aucune recette pour $label', ({ raw }) => {
    expect([...parseFavoriteIds(raw)]).toEqual([]);
  });
});
