/** Échec attendu de l'import (site injoignable, page sans recette) : message montrable à l'utilisateur. */
export class ImportFailure extends Error {
  override readonly name: string = 'ImportFailure';
}

/** URL refusée par la politique anti-SSRF (schéma, port, identifiants, adresse non publique). */
export class UnsafeUrlError extends ImportFailure {
  override readonly name = 'UnsafeUrlError';
}

/** Toutes les places d'import du serveur sont prises : la page demandée n'est pas en cause. */
export class ImportSaturatedError extends Error {
  override readonly name = 'ImportSaturatedError';
}

/** Le compte a déjà un import en cours. */
export class ImportAlreadyRunningError extends Error {
  override readonly name = 'ImportAlreadyRunningError';
}
