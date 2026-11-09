import { QUALITY_STEPS, centerSquare, fitWithin } from './image-sizing';

describe('fitWithin — côté long ramené à la limite', () => {
  it.each([
    ['un paysage', 4000, 3000, { width: 1600, height: 1200 }],
    ['un portrait', 3000, 4000, { width: 1200, height: 1600 }],
    ['un carré', 2000, 2000, { width: 1600, height: 1600 }],
    [
      'une photo de téléphone aux proportions non rondes',
      4032,
      3024,
      { width: 1600, height: 1200 },
    ],
    ['un panorama', 9000, 2000, { width: 1600, height: 356 }],
    ['une image tout juste à la limite', 1600, 900, { width: 1600, height: 900 }],
  ])('réduit %s (%i × %i) en gardant ses proportions', (_cas, width, height, expected) => {
    expect(fitWithin(width, height, 1600)).toStrictEqual(expected);
  });

  it.each([
    ['une petite image', 800, 600],
    ['une vignette carrée', 512, 512],
  ])('n’agrandit pas %s (%i × %i)', (_cas, width, height) => {
    expect(fitWithin(width, height, 1600)).toStrictEqual({ width, height });
  });

  it.each([
    ['une bande horizontale', 10_000, 1, { width: 1600, height: 1 }],
    ['une bande verticale', 3, 20_000, { width: 1, height: 1600 }],
  ])('garde au moins un pixel de côté pour %s', (_cas, width, height, expected) => {
    expect(fitWithin(width, height, 1600)).toStrictEqual(expected);
  });

  it('suit la limite demandée', () => {
    expect(fitWithin(4000, 3000, 512)).toStrictEqual({ width: 512, height: 384 });
  });
});

describe('centerSquare — recadrage carré centré', () => {
  it.each([
    ['un paysage', 4000, 3000, { x: 500, y: 0, size: 3000 }],
    ['un portrait', 3000, 4000, { x: 0, y: 500, size: 3000 }],
    ['un carré', 512, 512, { x: 0, y: 0, size: 512 }],
  ])('garde le centre d’%s (%i × %i)', (_cas, width, height, expected) => {
    expect(centerSquare(width, height)).toStrictEqual(expected);
  });

  it('place le carré sur un pixel entier quand la marge est impaire', () => {
    const square = centerSquare(1001, 1000);

    expect(square.size).toBe(1000);
    expect(square.y).toBe(0);
    expect(Number.isInteger(square.x)).toBe(true);
    expect([0, 1]).toContain(square.x);
  });
});

describe('QUALITY_STEPS', () => {
  it('essaie la qualité de 0,82 puis 0,72 puis 0,6', () => {
    expect(QUALITY_STEPS).toStrictEqual([0.82, 0.72, 0.6]);
  });
});
