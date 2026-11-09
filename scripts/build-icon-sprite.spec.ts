import { describe, expect, it } from 'vitest';
import { buildSprite } from './build-icon-sprite.mjs';
import { iconNamesOf, spriteUrlOf, symbolsOf } from './testing/sprite-source.js';

const GLASS_BOLD = '<path d="M232.49,215.51,185,168a92.12,92.12,0,1,0-17,17l47.53,47.54Z"/>';
const HEART_BOLD = '<path d="M178,36c-20.09,0-37.92,7.93-50,21.56C115.92,43.93,98.09,36,78,36Z"/>';
const HEART_FILL = '<path d="M240,102c0,70-103.79,126.66-108.21,129a8,8,0,0,1-7.58,0Z"/>';
const PLAY_FILL =
  '<path d="M240,128a15.74,15.74,0,0,1-7.6,13.51L88.32,229.65Z"/><circle cx="8" cy="8" r="4"/>';

const phosphorFile = (body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="currentColor">${body}</svg>\n`;

const PHOSPHOR: ReadonlyMap<string, string> = new Map([
  ['magnifying-glass/bold', phosphorFile(GLASS_BOLD)],
  ['heart/bold', phosphorFile(HEART_BOLD)],
  ['heart/fill', phosphorFile(HEART_FILL)],
  ['play/fill', phosphorFile(PLAY_FILL)],
]);

const readIcon = (phosphor: string, weight: string): string | undefined =>
  PHOSPHOR.get(`${phosphor}/${weight}`);

const MANIFEST = {
  search: { phosphor: 'magnifying-glass', weight: 'bold' },
  heart: { phosphor: 'heart', weight: 'bold' },
  'heart-fill': { phosphor: 'heart', weight: 'fill' },
};

describe('buildSprite', () => {
  it('embarque un symbole par icône de la liste, avec le dessin Phosphor de la graisse demandée', () => {
    const { svg } = buildSprite(MANIFEST, readIcon);

    expect(symbolsOf(svg)).toEqual([
      { id: 'heart', viewBox: '0 0 256 256', body: HEART_BOLD },
      { id: 'heart-fill', viewBox: '0 0 256 256', body: HEART_FILL },
      { id: 'search', viewBox: '0 0 256 256', body: GLASS_BOLD },
    ]);
  });

  it('garde tous les éléments du dessin d’une icône', () => {
    const { svg } = buildSprite({ 'play-fill': { phosphor: 'play', weight: 'fill' } }, readIcon);

    expect(symbolsOf(svg)).toEqual([{ id: 'play-fill', viewBox: '0 0 256 256', body: PLAY_FILL }]);
  });

  it('produit les mêmes octets à chaque génération', () => {
    expect(buildSprite(MANIFEST, readIcon)).toEqual(buildSprite(MANIFEST, readIcon));
  });

  it('ne dépend pas de l’ordre des entrées de la liste', () => {
    const reordered = {
      'heart-fill': MANIFEST['heart-fill'],
      search: MANIFEST.search,
      heart: MANIFEST.heart,
    };

    expect(buildSprite(reordered, readIcon)).toEqual(buildSprite(MANIFEST, readIcon));
  });

  it('nomme le fichier d’après une empreinte de son contenu', () => {
    const { fileName } = buildSprite(MANIFEST, readIcon);

    expect(fileName).toMatch(/^sprite\.[0-9a-f]{8,}\.svg$/);
  });

  it('change d’empreinte quand le dessin d’une icône change', () => {
    const redrawn = (phosphor: string, weight: string): string | undefined =>
      phosphor === 'heart' && weight === 'fill'
        ? phosphorFile('<path d="M1,1Z"/>')
        : readIcon(phosphor, weight);

    const before = buildSprite(MANIFEST, readIcon);
    const after = buildSprite(MANIFEST, redrawn);

    expect(after.svg).not.toBe(before.svg);
    expect(after.fileName).not.toBe(before.fileName);
  });

  it('change d’empreinte quand une icône rejoint la liste', () => {
    const before = buildSprite(MANIFEST, readIcon);
    const after = buildSprite(
      { ...MANIFEST, 'play-fill': { phosphor: 'play', weight: 'fill' } },
      readIcon,
    );

    expect(after.fileName).not.toBe(before.fileName);
  });

  it('expose le type des noms d’icônes et l’adresse du sprite généré', () => {
    const { typesSource, fileName } = buildSprite(MANIFEST, readIcon);

    expect(iconNamesOf(typesSource)).toEqual(['heart', 'heart-fill', 'search']);
    expect(spriteUrlOf(typesSource)).toBe(`/icons/${fileName}`);
  });

  it('refuse une icône que Phosphor ne connaît pas, en la nommant', () => {
    const manifest = { ...MANIFEST, mystere: { phosphor: 'pas-une-icone', weight: 'bold' } };

    expect(() => buildSprite(manifest, readIcon)).toThrow('pas-une-icone');
  });

  it.each([
    {
      cas: 'une graisse hors Bold et Fill',
      manifest: { heart: { phosphor: 'heart', weight: 'regular' } },
      fautif: 'heart',
    },
    { cas: 'une entrée sans graisse', manifest: { heart: { phosphor: 'heart' } }, fautif: 'heart' },
    {
      cas: 'un nom hors kebab-case',
      manifest: { Heart_Icon: { phosphor: 'heart', weight: 'bold' } },
      fautif: 'Heart_Icon',
    },
  ])('refuse une liste avec $cas, en nommant l’entrée fautive', ({ manifest, fautif }) => {
    expect(() => buildSprite(manifest, readIcon)).toThrow(fautif);
  });

  it.each([
    { cas: 'vide', manifest: {} },
    { cas: 'qui n’est pas un objet', manifest: ['heart'] },
  ])('refuse une liste $cas', ({ manifest }) => {
    expect(() => buildSprite(manifest, readIcon)).toThrow();
  });
});
