const NUMBER = String.raw`\d+(?:[.,]\d+)?(?:\/\d+(?:[.,]\d+)?)?`;

// L'unité doit finir le mot : « 2 gâteaux » ou « 2 l’un » ne sont ni des grammes ni des litres.
const UNIT = String.raw`(?:mg|kg|g|ml|cl|dl|l)(?![\p{L}\d'’])|c\.(?:\s?à\s(?:soupe|café))?(?=\s)|cuill[eè]re`;

const ANY_NUMBER = new RegExp(NUMBER, 'gu');
const MEASURED_NUMBER = new RegExp(`${NUMBER}(?=\\s?(?:${UNIT}))`, 'gu');

const valueOf = (written: string): number => {
  const [numerator = '', denominator] = written.replace(/,/g, '.').split('/');
  const value = Number(numerator);
  return denominator === undefined ? value : value / Number(denominator);
};

const format = (value: number): string => String(Math.round(value * 10) / 10).replace('.', ',');

const scaleWith =
  (ratio: number) =>
  (written: string): string => {
    const value = valueOf(written);
    return ratio === 1 || !Number.isFinite(value) ? written : format(value * ratio);
  };

/** Multiplie chaque nombre (ou fraction) d'une quantité d'ingrédient : « 1/2 » × 2 → « 1 ». */
export const scaleQuantity = (amount: string, ratio: number): string =>
  amount.replace(ANY_NUMBER, scaleWith(ratio));

/**
 * Multiplie, dans le texte d'une étape, les seuls nombres suivis d'une unité de poids, de volume
 * ou de cuillère : durées, températures et nombres d'ustensiles ne suivent pas les convives.
 */
export const scaleStepText = (text: string, ratio: number): string =>
  text.replace(MEASURED_NUMBER, scaleWith(ratio));

/** Nombre de convives annoncé à l'écran. */
export const servingsLabel = (count: number): string =>
  `${count} ${count === 1 ? 'personne' : 'personnes'}`;
