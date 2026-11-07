import { z } from 'zod';
import { UserNameSchema } from './user-name.model.js';

/** Strict : Better Auth accepterait aussi une `image` arbitraire, affichée plus tard. */
export const UpdateUserSchema = z.strictObject({ name: UserNameSchema });
