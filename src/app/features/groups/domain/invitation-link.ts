import { InvitationTokenSchema } from '../../../core/models/group.model';

export const invitationLink = (origin: string, token: string): string =>
  `${origin}/invitation#${token}`;

export const tokenFromFragment = (fragment: string | null): string | null =>
  InvitationTokenSchema.safeParse(fragment).data ?? null;
