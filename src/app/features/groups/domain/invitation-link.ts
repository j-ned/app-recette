export const invitationLink = (origin: string, token: string): string =>
  `${origin}/invitation#${token}`;
