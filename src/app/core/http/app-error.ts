/** Erreur applicative indépendante du transport : le domaine la lit sans dépendre d'Angular. */
interface FieldError {
  readonly path: string;
  readonly message: string;
}

export type AppError =
  | { readonly kind: 'unauthenticated'; readonly code?: string }
  | { readonly kind: 'forbidden'; readonly code?: string }
  | {
      readonly kind: 'rate-limited';
      readonly retryAfterSeconds: number | null;
      readonly code?: string;
    }
  | { readonly kind: 'invalid'; readonly errors: readonly FieldError[]; readonly code?: string }
  | { readonly kind: 'not-found'; readonly code?: string }
  | { readonly kind: 'conflict'; readonly code?: string }
  | { readonly kind: 'network' }
  | { readonly kind: 'server'; readonly code?: string };
