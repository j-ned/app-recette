import { z } from 'zod';

const SessionUserSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  email: z.email(),
  emailVerified: z.boolean(),
  image: z.string().nullish(),
});

/** `null` sans session ; le jeton de session n'est pas déclaré, donc jamais transmis. */
export const GetSessionResponseSchema = z
  .object({
    user: SessionUserSchema,
    session: z.object({ expiresAt: z.iso.datetime() }),
  })
  .nullable();

export type GetSessionResponse = z.infer<typeof GetSessionResponseSchema>;
