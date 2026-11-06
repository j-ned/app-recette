import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import type {
  RecipeCategory,
  RecipeDifficulty,
  RecipeIngredient,
  RecipeStep,
} from '../../src/app/core/models/recipe.model';

export const recipes = pgTable(
  'recipes',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    synopsis: text('synopsis').notNull(),
    category: text('category').$type<RecipeCategory>().notNull(),
    imageUrl: text('image_url').notNull(),
    bannerUrl: text('banner_url'),
    prepTimeMinutes: integer('prep_time_minutes').notNull(),
    cookTimeMinutes: integer('cook_time_minutes').notNull(),
    servings: integer('servings').notNull(),
    difficulty: text('difficulty').$type<RecipeDifficulty>().notNull(),
    matchPercentage: integer('match_percentage').notNull().default(98),
    tags: jsonb('tags')
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    caloriesPerServing: integer('calories_per_serving'),
    isFavorite: boolean('is_favorite').notNull().default(false),
    ingredients: jsonb('ingredients')
      .$type<RecipeIngredient[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    steps: jsonb('steps')
      .$type<RecipeStep[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('recipes_created_at_idx').on(t.createdAt.desc())],
);

export type RecipeRow = typeof recipes.$inferSelect;
export type NewRecipeRow = typeof recipes.$inferInsert;

/** Une ligne par clé (budget + IP) : la fenêtre courante et son compteur. */
export const rateLimits = pgTable(
  'rate_limits',
  {
    key: text('key').primaryKey(),
    windowStart: bigint('window_start', { mode: 'number' }).notNull(),
    count: integer('count').notNull(),
  },
  (t) => [index('rate_limits_window_start_idx').on(t.windowStart)],
);
