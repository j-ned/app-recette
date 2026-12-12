import { scaleQuantity, scaleStepText, servingsLabel } from './servings-scale';

describe('scaleQuantity — quantité d’un ingrédient', () => {
  it.each([
    { amount: '300 g', ratio: 2, scaled: '600 g' },
    { amount: '1,2 kg', ratio: 0.5, scaled: '0,6 kg' },
    { amount: '15 g', ratio: 0.5, scaled: '7,5 g' },
    { amount: '3 pièces', ratio: 1 / 3, scaled: '1 pièces' },
    { amount: '1', ratio: 2 / 3, scaled: '½' },
    { amount: '1/2', ratio: 1.5, scaled: '1' },
    { amount: '1/2', ratio: 2, scaled: '1' },
    { amount: '1 pincée', ratio: 4, scaled: '4 pincée' },
    { amount: 'Une poignée', ratio: 2, scaled: 'Une poignée' },
    { amount: '1/0 g', ratio: 2, scaled: '1/0 g' },
  ])('« $amount » × $ratio → « $scaled »', ({ amount, ratio, scaled }) => {
    expect(scaleQuantity(amount, ratio)).toBe(scaled);
  });
});

describe('scaleQuantity — arrondi de cuisine', () => {
  it.each([
    { amount: '1', ratio: 0.25, scaled: '½' },
    { amount: '2', ratio: 0.25, scaled: '½' },
    { amount: '3', ratio: 0.1, scaled: '½' },
    { amount: '1', ratio: 1.6, scaled: '1½' },
    { amount: '3', ratio: 0.5, scaled: '1½' },
    { amount: '1 (450 g)', ratio: 0.25, scaled: '½ (115 g)' },
    { amount: '200 g', ratio: 0.25, scaled: '50 g' },
    { amount: '45 g', ratio: 0.5, scaled: '23 g' },
    { amount: '7 g', ratio: 0.5, scaled: '3,5 g' },
    { amount: '250 ml', ratio: 0.3, scaled: '75 ml' },
    { amount: '2 c. à soupe', ratio: 0.25, scaled: '½ c. à soupe' },
    { amount: '3 cuillères', ratio: 0.5, scaled: '1½ cuillères' },
    { amount: '10 cl', ratio: 0.25, scaled: '2,5 cl' },
    { amount: '1 kg', ratio: 0.25, scaled: '0,3 kg' },
  ])('« $amount » × $ratio → « $scaled »', ({ amount, ratio, scaled }) => {
    expect(scaleQuantity(amount, ratio)).toBe(scaled);
  });
});

describe('scaleStepText — texte d’une étape', () => {
  it.each([
    { text: "Ajouter les tomates et 60 cl d'eau", scaled: "Ajouter les tomates et 120 cl d'eau" },
    { text: 'Faire fondre 15 g de beurre.', scaled: 'Faire fondre 30 g de beurre.' },
    { text: 'Verser 1,5 l de bouillon', scaled: 'Verser 3 l de bouillon' },
    { text: 'Ajouter 200g de farine', scaled: 'Ajouter 400g de farine' },
    { text: 'Peser 1 kg de bœuf', scaled: 'Peser 2 kg de bœuf' },
    { text: 'Mariner dans 1 c. à soupe de soja', scaled: 'Mariner dans 2 c. à soupe de soja' },
    { text: 'Ajouter 2 cuillères de miel', scaled: 'Ajouter 4 cuillères de miel' },
    { text: 'Mariner dans 1 c. de sauce soja', scaled: 'Mariner dans 2 c. de sauce soja' },
    { text: 'Ajouter 1/2 l de lait', scaled: 'Ajouter 1 l de lait' },
  ])('ajuste « $text »', ({ text, scaled }) => {
    expect(scaleStepText(text, 2)).toBe(scaled);
  });

  it.each([
    { text: 'Poser 450 g de reblochon', scaled: 'Poser 115 g de reblochon' },
    { text: 'Ajouter 2 c. à soupe de crème', scaled: 'Ajouter ½ c. à soupe de crème' },
  ])('arrondit « $text » pour un quart des convives', ({ text, scaled }) => {
    expect(scaleStepText(text, 0.25)).toBe(scaled);
  });

  it.each([
    'Enfourner 10 min à 200 °C, puis 2 min sous le gril',
    'Laisser reposer 1 h au frais',
    'Beurrer 4 ramequins',
    'Cuire les œufs 6 min 30',
    'Remplir 2 l’un après l’autre',
    'Ajouter 2 gousses d’ail',
    'Couper 2 gâteaux en parts',
    'Poser 1 lèchefrite sous la grille',
    'Cuire 9 à 10 min',
    '',
  ])('laisse « %s » tel quel : ni durée, ni température, ni nombre sans unité', (text) => {
    expect(scaleStepText(text, 3)).toBe(text);
  });

  it.each(["Ajouter 60 cl d'eau et 15 g de beurre, cuire 10 min à 200 °C", 'Verser 1/2 l de lait'])(
    'rend le texte inchangé pour le nombre de convives d’origine : « %s »',
    (text) => {
      expect(scaleStepText(text, 1)).toBe(text);
    },
  );
});

describe('servingsLabel — nombre de convives annoncé', () => {
  it.each([
    { count: 1, label: '1 personne' },
    { count: 2, label: '2 personnes' },
    { count: 12, label: '12 personnes' },
  ])('annonce $count convive(s) : « $label »', ({ count, label }) => {
    expect(servingsLabel(count)).toBe(label);
  });
});
