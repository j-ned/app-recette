import type { Recipe } from '../../../core/models/recipe.model';
import { aRecipe } from '../../recipes/testing/recipe.builder';
import { pickableRecipes } from './recipe-picker';

const titled = (title: string, id = title): Recipe => aRecipe({ id, title });

const titlesOf = (picked: readonly { title: string }[]): string[] =>
  picked.map(({ title }) => title);

const CATALOGUE = [
  titled('Tarte aux poireaux', 'tarte'),
  titled('Éclair au café', 'eclair'),
  titled('Blanquette de veau', 'blanquette'),
  titled('tarte Tatin', 'tatin'),
  titled('Crème brûlée', 'creme'),
];

describe('pickableRecipes (recettes proposées à la citation)', () => {
  it('propose tout le catalogue par titre dans l’ordre alphabétique français pour une recherche vide', () => {
    expect(pickableRecipes(CATALOGUE, '')).toEqual([
      { id: 'blanquette', title: 'Blanquette de veau' },
      { id: 'creme', title: 'Crème brûlée' },
      { id: 'eclair', title: 'Éclair au café' },
      { id: 'tarte', title: 'Tarte aux poireaux' },
      { id: 'tatin', title: 'tarte Tatin' },
    ]);
  });

  it.each([
    {
      label: 'sans tenir compte de la casse',
      query: 'TARTE',
      titles: ['Tarte aux poireaux', 'tarte Tatin'],
    },
    { label: 'sans accent dans la recherche', query: 'eclair', titles: ['Éclair au café'] },
    { label: 'avec un accent absent du titre', query: 'poîreaux', titles: ['Tarte aux poireaux'] },
    { label: 'sur une partie du titre', query: 'brul', titles: ['Crème brûlée'] },
    { label: 'en ignorant les espaces autour', query: '  veau  ', titles: ['Blanquette de veau'] },
  ])('retrouve une recette par son titre $label', ({ query, titles }) => {
    expect(titlesOf(pickableRecipes(CATALOGUE, query))).toEqual(titles);
  });

  it('ne propose rien quand aucun titre ne correspond', () => {
    expect(pickableRecipes(CATALOGUE, 'pistou')).toEqual([]);
  });

  it('ne propose que les 20 premières recettes dans l’ordre alphabétique', () => {
    const many = Array.from({ length: 25 }, (_, i) =>
      titled(`Recette ${String(25 - i).padStart(2, '0')}`),
    );

    expect(titlesOf(pickableRecipes(many, ''))).toEqual(
      Array.from({ length: 20 }, (_, i) => `Recette ${String(i + 1).padStart(2, '0')}`),
    );
  });

  it('borne au nombre demandé, après tri', () => {
    expect(titlesOf(pickableRecipes(CATALOGUE, '', 2))).toEqual([
      'Blanquette de veau',
      'Crème brûlée',
    ]);
  });

  it('laisse intact le catalogue reçu', () => {
    const catalogue = [titled('Tarte aux poireaux'), titled('Blanquette de veau')];

    pickableRecipes(catalogue, '');

    expect(titlesOf(catalogue)).toEqual(['Tarte aux poireaux', 'Blanquette de veau']);
  });
});
