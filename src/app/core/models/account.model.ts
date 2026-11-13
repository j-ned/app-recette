import * as z from 'zod';
import { UserNameSchema } from './user-name.model.js';
import { RecipeSchema } from './recipe.model.js';

/** Strict : Better Auth accepterait aussi une `image` arbitraire, affichée plus tard. */
export const UpdateUserSchema = z.strictObject({ name: UserNameSchema });

/** Une seule règle pour Better Auth (inscription, changement) et la définition du mot de passe. */
export const PASSWORD_LENGTH = { min: 12, max: 128 } as const;

export const SetPasswordSchema = z.strictObject({
  newPassword: z
    .string()
    .min(
      PASSWORD_LENGTH.min,
      `Le mot de passe doit contenir au moins ${String(PASSWORD_LENGTH.min)} caractères.`,
    )
    .max(
      PASSWORD_LENGTH.max,
      `Le mot de passe ne doit pas dépasser ${String(PASSWORD_LENGTH.max)} caractères.`,
    ),
});

export const MyRecipesResponseSchema = z.object({
  recipes: z.array(RecipeSchema),
  hasMore: z.boolean(),
});

export type MyRecipes = z.infer<typeof MyRecipesResponseSchema>;

export const LinkedAccountSchema = z.object({ id: z.string(), providerId: z.string() });

export const LinkedAccountsSchema = z.array(LinkedAccountSchema);

export type LinkedAccount = z.infer<typeof LinkedAccountSchema>;

/** Ni jeton ni adresse IP : l'écran n'affiche que l'appareil et l'activité. */
const DeviceSessionSchema = z.object({
  id: z.string().min(1),
  current: z.boolean(),
  userAgent: z.string().min(1).nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
});

export const DeviceSessionsSchema = z.array(DeviceSessionSchema);

export type DeviceSession = z.infer<typeof DeviceSessionSchema>;

const BackupCodesSchema = z.array(z.string().min(1)).min(1).max(20);

export const TwoFactorEnableResponseSchema = z.object({
  totpURI: z.string().startsWith('otpauth://totp/'),
  backupCodes: BackupCodesSchema,
});

export type TwoFactorEnrollment = z.infer<typeof TwoFactorEnableResponseSchema>;

export const BackupCodesResponseSchema = z.object({ backupCodes: BackupCodesSchema });
