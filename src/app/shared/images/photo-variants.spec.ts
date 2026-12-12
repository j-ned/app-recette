import { PHOTO_WIDTHS, photoSrcset, resizedPhoto } from './photo-variants';

const UNSPLASH = 'https://images.unsplash.com/photo-1641848421637-713a3eb9c6cc';

describe('resizedPhoto', () => {
  it('demande à Unsplash la largeur voulue, en qualité 75 et au format du navigateur', () => {
    expect(resizedPhoto(`${UNSPLASH}?w=1600&q=80`, 640)).toBe(`${UNSPLASH}?w=640&q=75&auto=format`);
  });

  it('garde les autres réglages d’une photo Unsplash', () => {
    expect(resizedPhoto(`${UNSPLASH}?h=900&fit=crop&w=1600`, 320)).toBe(
      `${UNSPLASH}?h=900&fit=crop&w=320&q=75&auto=format`,
    );
  });

  it('ajoute la largeur à une photo Unsplash qui n’en a pas', () => {
    expect(resizedPhoto(UNSPLASH, 480)).toBe(`${UNSPLASH}?w=480&q=75&auto=format`);
  });

  it.each([
    [
      'une photo envoyée sur le site',
      'https://recetteflix.nedellec-julien.fr/photos/recipes/a.webp',
    ],
    ['un autre site', 'https://example.com/tarte.jpg?w=1600'],
    ['un hôte qui imite Unsplash', 'https://images.unsplash.com.example.com/photo-1?w=1600'],
    ['une adresse relative', '/photos/recipes/a.webp'],
    ['une adresse invalide', 'pas une adresse'],
    ['une adresse vide', ''],
  ])('rend telle quelle %s', (_case, url) => {
    expect(resizedPhoto(url, 640)).toBe(url);
  });
});

describe('photoSrcset', () => {
  it('propose chaque largeur d’une photo Unsplash, de la plus petite à la plus grande', () => {
    expect(photoSrcset(`${UNSPLASH}?w=1600`)).toBe(
      PHOTO_WIDTHS.map(
        (width) => `${UNSPLASH}?w=${String(width)}&q=75&auto=format ${String(width)}w`,
      ).join(', '),
    );
    expect(PHOTO_WIDTHS).toEqual([320, 480, 640, 960]);
  });

  it.each([
    [
      'une photo envoyée sur le site',
      'https://recetteflix.nedellec-julien.fr/photos/recipes/a.webp',
    ],
    ['une adresse invalide', 'pas une adresse'],
  ])('ne propose rien pour %s', (_case, url) => {
    expect(photoSrcset(url)).toBeNull();
  });
});
