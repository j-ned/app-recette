/** Échec attendu de l'import (site injoignable, page sans recette) : message montrable à l'utilisateur. */
export class ImportFailure extends Error {
  override readonly name: string = 'ImportFailure';
}

/** URL refusée par la politique anti-SSRF (schéma, port, identifiants, adresse non publique). */
export class UnsafeUrlError extends ImportFailure {
  override readonly name = 'UnsafeUrlError';
}
