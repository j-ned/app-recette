/** Lettre et accent : `eacute`, `Agrave`, `ccedil`… */
const ACCENTS: Readonly<Record<string, string>> = {
  acute: '\u0301',
  grave: '\u0300',
  circ: '\u0302',
  uml: '\u0308',
  cedil: '\u0327',
  tilde: '\u0303',
};
const ACCENTED = /^([a-z])(acute|grave|circ|uml|cedil|tilde)$/i;

const NAMED: ReadonlyMap<string, string> = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['nbsp', '\u00a0'],
  ['lsquo', '‘'],
  ['rsquo', '’'],
  ['ldquo', '“'],
  ['rdquo', '”'],
  ['laquo', '«'],
  ['raquo', '»'],
  ['hellip', '…'],
  ['ndash', '–'],
  ['mdash', '—'],
  ['deg', '°'],
  ['times', '×'],
  ['euro', '€'],
  ['oelig', 'œ'],
  ['OElig', 'Œ'],
  ['aelig', 'æ'],
  ['AElig', 'Æ'],
  ['frac12', '½'],
  ['frac14', '¼'],
  ['frac34', '¾'],
]);

function namedCharacter(name: string): string | undefined {
  const [, letter, accent] = ACCENTED.exec(name) ?? [];
  if (letter && accent) return (letter + (ACCENTS[accent.toLowerCase()] ?? '')).normalize('NFC');
  return NAMED.get(name);
}

/** Ni caractère de contrôle (Postgres refuse le nul), ni moitié de paire, ni hors d'Unicode. */
function numberedCharacter(code: number): string | undefined {
  const printable = code >= 0x20 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff);
  return printable ? String.fromCodePoint(code) : undefined;
}

const ENTITY = /&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,8}\d{0,2}));/gi;

/**
 * Entités HTML courantes des recettes, décodées une seule fois ; une entité inconnue reste telle
 * quelle. Le résultat est du texte, jamais du HTML : à afficher par interpolation.
 */
export const decodeHtmlEntities = (text: string): string =>
  text.replace(ENTITY, (written, decimal?: string, hexadecimal?: string, name?: string) => {
    if (name) return namedCharacter(name) ?? written;
    const code = decimal ? Number.parseInt(decimal, 10) : Number.parseInt(hexadecimal ?? '', 16);
    return numberedCharacter(code) ?? written;
  });
