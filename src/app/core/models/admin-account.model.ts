import * as z from 'zod';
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

export const AdminAccountPageSchema = z.object({
  items: z.array(AdminAccountSchema),
  total: z.number().int().min(0),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
});

export type AdminAccountPage = Readonly<
  Omit<z.infer<typeof AdminAccountPageSchema>, 'items'> & { items: readonly AdminAccount[] }
>;

export const AdminAccountQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((q) => (q === '' ? undefined : q)),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

export const BanReasonSchema = z
  .string()
  .trim()
  .min(1, 'Indiquez le motif du bannissement.')
  .max(200, 'Le motif ne doit pas dépasser 200 caractères.');

/** `null` : sans limite. Aucune autre durée n'est représentable. */
const BanDurationDaysSchema = z.union([z.literal(1), z.literal(7), z.literal(30), z.null()]);

export type BanDurationDays = z.infer<typeof BanDurationDaysSchema>;

export const BanAccountSchema = z.strictObject({
  reason: BanReasonSchema,
  durationDays: BanDurationDaysSchema,
});

export type BanAccountInput = z.infer<typeof BanAccountSchema>;
