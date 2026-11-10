import { describe, expect, it } from 'vitest';
import { anUploadId } from '../testing/upload-builder.js';
import { classifyImageUrl, finalKey } from './photo-keys.js';

const ID = anUploadId(7);

const withCredentials = (url: string): string => {
  const parsed = new URL(url);
  parsed.username = 'ana';
  parsed.password = 'secret';
  return parsed.href;
};

describe('finalKey', () => {
  it.each([
    ['recipe', 'image/webp', `recipes/${ID}.webp`],
    ['recipe', 'image/jpeg', `recipes/${ID}.jpg`],
    ['avatar', 'image/webp', `avatars/${ID}.webp`],
    ['avatar', 'image/jpeg', `avatars/${ID}.jpg`],
  ] as const)('range un envoi %s en %s sous %s', (purpose, contentType, expected) => {
    expect(finalKey(purpose, ID, contentType)).toBe(expected);
  });
});

describe.each([
  ['sous un chemin de l’application', 'https://recetteflix.nedellec-julien.fr/photos'],
  ['sur une origine dédiée', 'https://photos.example'],
])('classifyImageUrl — base publique %s', (_base, base) => {
  const origin = new URL(base).origin;

  it.each([
    ['une photo de recette WebP', `${base}/recipes/${ID}.webp`, 'recipe'],
    ['une photo de recette JPEG', `${base}/recipes/${ID}.jpg`, 'recipe'],
    ['un avatar WebP', `${base}/avatars/${ID}.webp`, 'avatar'],
    ['un avatar JPEG', `${base}/avatars/${ID}.jpg`, 'avatar'],
  ] as const)('reconnaît %s hébergé, avec son usage et son envoi', (_case, url, purpose) => {
    expect(classifyImageUrl(url, base)).toEqual({ kind: 'hosted', purpose, id: ID });
  });

  it.each([
    ['le port par défaut explicite', `${base.replace(origin, `${origin}:443`)}/recipes/${ID}.webp`],
    [
      'un hôte en majuscules',
      `${base.replace(origin, origin.toUpperCase().replace('HTTPS', 'https'))}/recipes/${ID}.webp`,
    ],
  ])('compare l’adresse analysée, pas le texte : %s reste hébergé', (_case, url) => {
    expect(classifyImageUrl(url, base)).toEqual({ kind: 'hosted', purpose: 'recipe', id: ID });
  });

  it.each([
    ['la zone temporaire', `${base}/tmp/${ID}`],
    ['un dossier inconnu', `${base}/autre/x`],
    ['un nom qui n’est pas un identifiant', `${base}/recipes/pas-un-uuid.webp`],
    ['une extension non servie', `${base}/recipes/${ID}.png`],
    ['un fichier sans extension', `${base}/recipes/${ID}`],
    ['un sous-dossier', `${base}/recipes/${ID}.webp/x`],
    ['une requête ajoutée', `${base}/recipes/${ID}.webp?v=2`],
    ['une remontée vers la zone temporaire', `${base}/recipes/../tmp/${ID}`],
    ['une remontée encodée', `${base}/recipes/%2e%2e/tmp/${ID}`],
    ['la racine de la base', `${base}/`],
    ['un fragment ajouté', `${base}/recipes/${ID}.webp#x`],
    ['des identifiants devant l’hôte', withCredentials(`${base}/recipes/${ID}.webp`)],
  ])(
    'classe à part une adresse sous la base qui n’est pas une photo définitive : %s',
    (_case, url) => {
      expect(classifyImageUrl(url, base)).toEqual({ kind: 'hosted-unknown' });
    },
  );

  it.each([
    ['une photo d’un autre site', 'https://images.unsplash.com/photo-1513104890138?w=800'],
    ['un domaine qui prolonge la base', `${base}.evil.example/recipes/${ID}.webp`],
    ['une base suivie d’identifiants', `${base}@evil.example/recipes/${ID}.webp`],
    ['un chemin qui prolonge la base', `${base}x/recipes/${ID}.webp`],
    ['un chemin voisin de la base', `${base}-autres/recipes/${ID}.webp`],
    ['la même adresse en http', `${base.replace('https:', 'http:')}/recipes/${ID}.webp`],
    [
      'une autre origine au même chemin',
      `https://evil.example${new URL(base).pathname.replace(/\/$/, '')}/recipes/${ID}.webp`,
    ],
  ])('traite comme externe %s', (_case, url) => {
    expect(classifyImageUrl(url, base)).toEqual({ kind: 'external' });
  });
});

describe('classifyImageUrl — base sous un chemin', () => {
  const base = 'https://recetteflix.nedellec-julien.fr/photos';

  it('traite comme externe une remontée qui sort du chemin de la base', () => {
    expect(classifyImageUrl(`${base}/../recipes/${ID}.webp`, base)).toEqual({ kind: 'external' });
  });

  it('traite comme externe une adresse de l’application hors du chemin des photos', () => {
    expect(
      classifyImageUrl(`https://recetteflix.nedellec-julien.fr/recipes/${ID}.webp`, base),
    ).toEqual({
      kind: 'external',
    });
  });
});
