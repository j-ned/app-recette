import * as z from 'zod';
import { RecipeDifficultySchema, type RecipeDifficulty } from '../../../core/models/recipe.model';
import { NO_CRITERIA, TIME_LIMITS, type CatalogCriteria } from './catalog-filter';

export const DIFFICULTY_SLUGS = {
  Facile: 'facile',
  Moyen: 'moyen',
  Difficile: 'difficile',
} as const satisfies Record<RecipeDifficulty, string>;

const CatalogQuerySchema = z.object({
  temps: z.string().optional().catch(undefined),
  difficulte: z.string().optional().catch(undefined),
  vegetarien: z.literal('1').optional().catch(undefined),
});

type CatalogQuery = Readonly<Partial<Record<'temps' | 'difficulte' | 'vegetarien', string>>>;

export const parseCatalogQuery = (query: unknown): CatalogCriteria => {
  const parsed = CatalogQuerySchema.safeParse(query);
  if (!parsed.success) return NO_CRITERIA;
  const { temps, difficulte, vegetarien } = parsed.data;
  const tokens = new Set(difficulte?.split(','));
  const requested = (difficulty: RecipeDifficulty): boolean =>
    tokens.has(DIFFICULTY_SLUGS[difficulty]);
  return {
    maxTotalMinutes: TIME_LIMITS.find((limit) => String(limit) === temps) ?? null,
    difficulties: {
      Facile: requested('Facile'),
      Moyen: requested('Moyen'),
      Difficile: requested('Difficile'),
    },
    vegetarianOnly: vegetarien === '1',
  };
};

export const serializeCatalogQuery = ({
  maxTotalMinutes,
  difficulties,
  vegetarianOnly,
}: CatalogCriteria): CatalogQuery => {
  const slugs = RecipeDifficultySchema.options
    .filter((difficulty) => difficulties[difficulty])
    .map((difficulty) => DIFFICULTY_SLUGS[difficulty]);
  return {
    ...(maxTotalMinutes === null ? {} : { temps: String(maxTotalMinutes) }),
    ...(slugs.length === 0 ? {} : { difficulte: slugs.join(',') }),
    ...(vegetarianOnly ? { vegetarien: '1' } : {}),
  };
};

export const isCatalogueUrl = (url: string): boolean => url.split(/[?#]/)[0] === '/';
