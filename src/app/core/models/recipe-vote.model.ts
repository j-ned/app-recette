import * as z from 'zod';
import { RecipeRatingSchema } from './recipe-rating.model.js';

export const VoteValueSchema = z.union([z.literal(1), z.literal(-1)]);

export type VoteValue = z.infer<typeof VoteValueSchema>;

export const CastVoteSchema = z.object({ value: VoteValueSchema });

const VoteCountSchema = z.number().int().min(0);

export const VoteCountsSchema = z.object({ up: VoteCountSchema, down: VoteCountSchema }).readonly();

export type VoteCounts = z.infer<typeof VoteCountsSchema>;

export const VoteTallySchema = VoteCountsSchema.unwrap()
  .extend({ mine: VoteValueSchema.nullable(), rating: RecipeRatingSchema })
  .readonly();

export type VoteTally = z.infer<typeof VoteTallySchema>;
