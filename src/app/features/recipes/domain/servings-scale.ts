const NUMBER = String.raw`\d+(?:[.,]\d+)?(?:\/\d+(?:[.,]\d+)?)?`;

// L'unité doit finir le mot : « 2 gâteaux » ou « 2 l’un » ne sont ni des grammes ni des litres.
const UNIT = String.raw`(?:mg|kg|g|ml|cl|dl|l)(?![\p{L}\d'’])|c\.(?:\s?à\s(?:soupe|café))?(?=\s)|cuill[eè]re`;

// Le nombre est capturé, et l'unité qui le suit aussi quand elle existe : l'arrondi en dépend.
const ANY_NUMBER = new RegExp(`(${NUMBER})(?=(\\s?(?:${UNIT}))?)`, 'gu');
const MEASURED_NUMBER = new RegExp(`(${NUMBER})(?=(\\s?(?:${UNIT})))`, 'gu');

const valueOf = (written: string): number => {
  const [numerator = '', denominator] = written.replace(/,/g, '.').split('/');
  const value = Number(numerator);
  return denominator === undefined ? value : value / Number(denominator);
};

const decimal = (value: number): string => String(Math.round(value * 10) / 10).replace('.', ',');

/** Au demi le plus proche, ½ au moins : on ne pose pas « 0,3 » oignon sur la planche. */
const halves = (value: number): string => {
  const rounded = Math.max(0.5, Math.round(value * 2) / 2);
  const whole = Math.floor(rounded);
  if (rounded === whole) return String(whole);
  return whole === 0 ? '½' : `${String(whole)}½`;
};

/** Grammes et millilitres : précis quand c'est peu, ronds quand c'est beaucoup. */
const fine = (value: number): string => {
  if (value < 10) return decimal(value);
  if (value < 100) return String(Math.round(value));
  return String(Math.round(value / 5) * 5);
};

const roundFor = (unit: string | undefined): ((value: number) => string) => {
  const name = unit?.trim();
  if (name === undefined || name.startsWith('c.') || name.startsWith('cuill')) return halves;
  return ['g', 'mg', 'ml'].includes(name) ? fine : decimal;
};

const scaleWith =
  (ratio: number) =>
  (_match: string, written: string, unit: string | undefined): string => {
    const value = valueOf(written);
    if (ratio === 1 || !Number.isFinite(value) || value === 0) return written;
    return roundFor(unit)(value * ratio);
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
