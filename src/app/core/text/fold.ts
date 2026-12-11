// La décomposition Unicode laisse les ligatures entières : « œuf » ne deviendrait jamais « oeuf ».
const LIGATURES: Readonly<Record<string, string>> = { œ: 'oe', Œ: 'OE', æ: 'ae', Æ: 'AE' };

/**
 * Forme de comparaison d'un texte : sans casse, accents ni ligatures, apostrophes unifiées.
 * Partagée par le front et l'API pour que la recherche y donne les mêmes résultats.
 */
export const fold = (text: string): string =>
  text
    .replace(/[’‘ʼ]/gu, "'")
    .replace(/[œŒæÆ]/gu, (ligature) => LIGATURES[ligature] ?? ligature)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
