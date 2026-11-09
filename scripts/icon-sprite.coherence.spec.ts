import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ICON_SPRITE_URL } from '../src/app/shared/ui/icon/icon-sprite.generated.js';
import { iconNamesOf, symbolsOf } from './testing/sprite-source.js';

const root = new URL('../', import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, root), 'utf8');

const manifestNames = (): string[] =>
  Object.keys(JSON.parse(read('src/app/shared/ui/icon/icons.manifest.json')) as object);

const manifestWeights = (): [string, unknown][] =>
  Object.entries(
    JSON.parse(read('src/app/shared/ui/icon/icons.manifest.json')) as Record<string, unknown>,
  ).map(([name, entry]) => [
    name,
    typeof entry === 'object' && entry !== null && 'weight' in entry ? entry.weight : undefined,
  ]);

const generatedNames = (): string[] =>
  iconNamesOf(read('src/app/shared/ui/icon/icon-sprite.generated.ts'));

describe('Sprite d’icônes — fichiers générés cohérents avec la liste', () => {
  it('sert le sprite sous /icons avec un nom versionné par empreinte', () => {
    expect(ICON_SPRITE_URL).toMatch(/^\/icons\/sprite\.[0-9a-f]{8,}\.svg$/);
  });

  it('ne laisse dans public/icons que le sprite référencé', () => {
    expect(readdirSync(new URL('public/icons/', root))).toEqual([
      ICON_SPRITE_URL.replace('/icons/', ''),
    ]);
  });

  it('déclare comme noms d’icônes exactement ceux de la liste', () => {
    expect(generatedNames()).toEqual([...manifestNames()].sort());
  });

  it('a un symbole, en grille 256, pour chaque nom d’icône et aucun autre', () => {
    const symbols = symbolsOf(read(`public${ICON_SPRITE_URL}`));

    expect(symbols.map(({ id }) => id)).toEqual(generatedNames());
    expect(symbols.filter(({ viewBox }) => viewBox !== '0 0 256 256')).toEqual([]);
    expect(symbols.filter(({ body }) => body === '')).toEqual([]);
  });

  it('réserve le suffixe -fill aux icônes de graisse Fill', () => {
    const weights = manifestWeights();

    expect(weights.length).toBeGreaterThan(0);
    expect(weights).toEqual(
      weights.map(([name]) => [name, name.endsWith('-fill') ? 'fill' : 'bold']),
    );
  });
});
