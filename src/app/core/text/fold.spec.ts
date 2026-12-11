import { fold } from './fold';

describe('fold — forme de comparaison d’un texte', () => {
  it.each([
    { cas: 'la casse', text: 'CRÊPES Inratables', folded: 'crepes inratables' },
    { cas: 'les accents', text: 'Crème brûlée façon Noël', folded: 'creme brulee facon noel' },
    { cas: 'la ligature œ', text: 'Bœuf aux Œufs', folded: 'boeuf aux oeufs' },
    { cas: 'la ligature æ', text: 'Salade Cæsar', folded: 'salade caesar' },
    { cas: 'l’apostrophe typographique', text: 'Flocons d’avoine', folded: "flocons d'avoine" },
    { cas: 'l’apostrophe ouvrante', text: 'l‘ail', folded: "l'ail" },
    { cas: 'un texte déjà plié', text: "d'avoine", folded: "d'avoine" },
    { cas: 'un texte vide', text: '', folded: '' },
  ])('ignore $cas', ({ text, folded }) => {
    expect(fold(text)).toBe(folded);
  });

  it.each(['Bœuf Bourguignon', 'Préparation de l’appareil', 'ÆØÅ', 'Ça va ?'])(
    'est idempotent : plier deux fois « %s » ne change rien',
    (text) => {
      expect(fold(fold(text))).toBe(fold(text));
    },
  );
});
