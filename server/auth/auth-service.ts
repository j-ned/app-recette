import { z } from 'zod';

/** Seule fabrique d'un `UserId` : un identifiant lu dans une session, jamais dans un corps. */
export const UserIdSchema = z.string().min(1).brand<'UserId'>();

export type UserId = z.infer<typeof UserIdSchema>;

export type Viewer =
  { readonly kind: 'anonymous' } | { readonly kind: 'user'; readonly id: UserId };

export interface AuthService {
  readonly handler: (request: Request) => Promise<Response>;
  readonly getViewer: (headers: Headers) => Promise<Viewer>;
}
