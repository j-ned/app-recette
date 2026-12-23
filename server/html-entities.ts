import { decodeHTMLStrict } from 'entities/decode';

const ENTITY = /&(?:#\d{1,7}|#x[\da-f]{1,6}|[a-z][\da-z]{1,31});/gi;

/** Caractère de contrôle hors blanc (Postgres refuse le nul), ou remplacement d'un code hors d'Unicode. */
const UNUSABLE = /(?!\s)\p{Cc}|\uFFFD/u;

/**
 * Entités HTML décodées une seule fois. Sans point-virgule final, rien n'est décodé : `&copy=2` dans
 * une adresse est un paramètre. Une entité inconnue ou sans caractère utilisable reste telle quelle.
 * Le résultat est du texte, jamais du HTML : à afficher par interpolation.
 */
export const decodeHtmlEntities = (text: string): string =>
  text.replace(ENTITY, (written) => {
    const character = decodeHTMLStrict(written);
    return UNUSABLE.test(character) ? written : character;
  });
