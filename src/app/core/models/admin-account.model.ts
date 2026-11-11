import { z } from 'zod';
import { UserRoleSchema } from './user-role.model.js';

/** Le client ne choisit pas la taille d'une page. */
export const ADMIN_PAGE_SIZE = 20;

const AccountStatusSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('active') }),
  z.object({
    kind: z.literal('banned'),
    reason: z.string().nullable(),
    expiresAt: z.iso.datetime().nullable(),
  }),
]);

export type AccountStatus = Readonly<z.infer<typeof AccountStatusSchema>>;

export const AdminAccountSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  // Pas `z.email()` : une adresse acceptée par Better Auth ne doit pas rendre la page invalide.
  email: z.string(),
  createdAt: z.iso.datetime(),
  role: UserRoleSchema,
  status: AccountStatusSchema,
  twoFactorEnabled: z.boolean(),
  activeSessions: z.number().int().min(0),
  self: z.boolean(),
  manageable: z.boolean(),
});

export type AdminAccount = Readonly<z.infer<typeof AdminAccountSchema>>;

export type AdminAccountPage = Readonly<{
  items: readonly AdminAccount[];
  total: number;
  page: number;
  pageSize: number;
}>;

export const AdminAccountQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((q) => (q === '' ? undefined : q)),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});
