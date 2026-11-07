/** Erreur applicative indépendante du transport : le domaine la lit sans dépendre d'Angular. */
interface FieldError {
  readonly path: string;
  readonly message: string;
}

export type AppError =
  | { readonly kind: 'unauthenticated'; readonly code?: string }
  | { readonly kind: 'forbidden'; readonly code?: string }
  | { readonly kind: 'rate-limited'; readonly retryAfterSeconds: number | null }
  | { readonly kind: 'invalid'; readonly errors: readonly FieldError[] }
  | { readonly kind: 'not-found' }
  | { readonly kind: 'network' }
  | { readonly kind: 'server' };
