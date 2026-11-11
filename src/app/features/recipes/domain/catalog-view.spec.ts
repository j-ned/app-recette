import { type CatalogView, catalogView, foundLabel, resultsAnnouncement } from './catalog-view';

describe('foundLabel', () => {
  it.each([
    { count: 0, label: '0 recette trouvée' },
    { count: 1, label: '1 recette trouvée' },
    { count: 2, label: '2 recettes trouvées' },
    { count: 17, label: '17 recettes trouvées' },
  ])('formule $count en « $label »', ({ count, label }) => {
    expect(foundLabel(count)).toBe(label);
  });
});

describe('catalogView', () => {
  it.each([
    {
      cas: 'le catalogue est indisponible, même affiné',
      state: { catalogue: 'unavailable', refined: true, visibleCount: 3 },
      kind: 'unavailable',
    },
    {
      cas: 'la vue est affinée pendant le chargement',
      state: { catalogue: 'loading', refined: true, visibleCount: 0 },
      kind: 'results',
    },
    {
      cas: 'la vue est affinée sur un catalogue vide',
      state: { catalogue: 'empty', refined: true, visibleCount: 0 },
      kind: 'results',
    },
    {
      cas: 'le catalogue charge sans affinage',
      state: { catalogue: 'loading', refined: false, visibleCount: 0 },
      kind: 'loading',
    },
    {
      cas: 'personne n’a publié de recette',
      state: { catalogue: 'empty', refined: false, visibleCount: 0 },
      kind: 'empty-catalogue',
    },
    {
      cas: 'le profil exclut toutes les recettes chargées',
      state: { catalogue: 'ready', refined: false, visibleCount: 0 },
      kind: 'results',
    },
    {
      cas: 'des recettes restent visibles sans affinage',
      state: { catalogue: 'ready', refined: false, visibleCount: 1 },
      kind: 'home',
    },
  ] as const)('choisit « $kind » quand $cas', ({ state, kind }) => {
    expect(catalogView(state)).toEqual({ kind });
  });
});

describe('resultsAnnouncement', () => {
  const view = (kind: CatalogView['kind']): CatalogView => ({ kind });

  it.each([
    {
      cas: 'compte les résultats de la grille quand un filtre est actif',
      input: { view: view('results'), filtering: true, resultCount: 1, visibleCount: 4 },
      text: '1 recette trouvée',
    },
    {
      cas: 'compte les recettes visibles de l’accueil quand le profil filtre',
      input: { view: view('home'), filtering: true, resultCount: 1, visibleCount: 4 },
      text: '4 recettes trouvées',
    },
    {
      cas: 'annonce zéro résultat',
      input: { view: view('results'), filtering: true, resultCount: 0, visibleCount: 0 },
      text: '0 recette trouvée',
    },
    {
      cas: 'reste vide sur l’accueil sans aucun filtre',
      input: { view: view('home'), filtering: false, resultCount: 6, visibleCount: 6 },
      text: '',
    },
    {
      cas: 'reste vide pendant le chargement',
      input: { view: view('loading'), filtering: true, resultCount: 0, visibleCount: 0 },
      text: '',
    },
    {
      cas: 'reste vide quand le catalogue est indisponible',
      input: { view: view('unavailable'), filtering: true, resultCount: 0, visibleCount: 0 },
      text: '',
    },
    {
      cas: 'reste vide sur le catalogue sans recette',
      input: { view: view('empty-catalogue'), filtering: true, resultCount: 0, visibleCount: 0 },
      text: '',
    },
  ])('$cas', ({ input, text }) => {
    expect(resultsAnnouncement(input)).toBe(text);
  });
});
