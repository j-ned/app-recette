import type { RecipeDifficulty } from '../../../core/models/recipe.model';
import type { CatalogCriteria, TimeLimit } from '../domain/catalog-filter';
import { aRecipe } from './recipe.builder';

export const someCriteria = ({
  maxTotalMinutes = null,
  difficulties = [],
  vegetarianOnly = false,
}: {
  readonly maxTotalMinutes?: TimeLimit | null;
  readonly difficulties?: readonly RecipeDifficulty[];
  readonly vegetarianOnly?: boolean;
} = {}): CatalogCriteria => ({
  maxTotalMinutes,
  difficulties: {
    Facile: difficulties.includes('Facile'),
    Moyen: difficulties.includes('Moyen'),
    Difficile: difficulties.includes('Difficile'),
  },
  vegetarianOnly,
});

export const SALADE = aRecipe({
  id: 'salade',
  title: 'Salade de lentilles',
  category: 'Végétarien',
  prepTimeMinutes: 10,
  cookTimeMinutes: 0,
  difficulty: 'Facile',
  tags: ['Fait maison'],
});
export const PEPE = aRecipe({
  id: 'pepe',
  title: 'Spaghetti cacio e pepe',
  category: 'Express (<20m)',
  prepTimeMinutes: 5,
  cookTimeMinutes: 10,
  difficulty: 'Moyen',
  tags: ['Végétarien'],
});
export const GRATIN = aRecipe({
  id: 'gratin',
  title: 'Gratin dauphinois',
  category: 'Classiques & Terroir',
  prepTimeMinutes: 20,
  cookTimeMinutes: 40,
  difficulty: 'Moyen',
  tags: ['Végétarien'],
});
export const SOUFFLE = aRecipe({
  id: 'souffle',
  title: 'Soufflé au fromage',
  category: 'Classiques & Terroir',
  prepTimeMinutes: 10,
  cookTimeMinutes: 20,
  difficulty: 'Difficile',
  tags: ['Végétarien'],
});
export const SMASH = aRecipe({
  id: 'smash',
  title: 'Smash burger maison',
  category: 'Tendances',
  prepTimeMinutes: 15,
  cookTimeMinutes: 10,
  difficulty: 'Facile',
  tags: ['Street food'],
});

export const CRITERIA_CATALOGUE = [SALADE, PEPE, GRATIN, SOUFFLE, SMASH] as const;

export const ALL_THREE_CRITERIA_URL = '/?temps=30&difficulte=facile,moyen&vegetarien=1';
