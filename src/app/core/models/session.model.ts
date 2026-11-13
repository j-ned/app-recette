import * as z from 'zod';
import { UserRoleSchema } from './user-role.model.js';

const SessionUserSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  email: z.email(),
  emailVerified: z.boolean(),
  image: z.string().nullable().default(null),
  createdAt: z.iso.datetime(),
  twoFactorEnabled: z.boolean(),
  role: UserRoleSchema,
});

/** `null` sans session ; le jeton de session n'est pas déclaré, donc jamais transmis. */
export const GetSessionResponseSchema = z
  .object({
    user: SessionUserSchema,
    session: z.object({ expiresAt: z.iso.datetime() }),
  })
  .nullable();

export type GetSessionResponse = z.infer<typeof GetSessionResponseSchema>;

/** Un compte protégé par la double authentification n'a pas encore de session : il doit fournir son code. */
export const SignInResponseSchema = z.union([
  z.object({ twoFactorRedirect: z.literal(true) }),
  z.object({ user: SessionUserSchema }),
]);
