import * as z from 'zod';

export const VoteValueSchema = z.union([z.literal(1), z.literal(-1)]);

export type VoteValue = z.infer<typeof VoteValueSchema>;

export const CastVoteSchema = z.object({ value: VoteValueSchema });

const VoteCountSchema = z.number().int().min(0);

export const VoteTallySchema = z
  .object({ up: VoteCountSchema, down: VoteCountSchema, mine: VoteValueSchema.nullable() })
  .readonly();

export type VoteTally = z.infer<typeof VoteTallySchema>;
