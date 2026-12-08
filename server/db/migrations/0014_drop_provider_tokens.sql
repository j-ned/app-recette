-- L'application ne rappelle jamais le fournisseur au nom d'un compte : les jetons qu'il a remis ne
-- servent à rien et ne sont plus écrits (server/auth/auth.ts). Ceux déjà en base sont effacés.
-- Sans retour possible, et sans besoin : la prochaine connexion par le fournisseur en remet de neufs,
-- qui ne sont pas gardés non plus.
UPDATE "accounts"
SET "access_token" = NULL,
    "refresh_token" = NULL,
    "id_token" = NULL,
    "access_token_expires_at" = NULL,
    "refresh_token_expires_at" = NULL
WHERE "access_token" IS NOT NULL
   OR "refresh_token" IS NOT NULL
   OR "id_token" IS NOT NULL
   OR "access_token_expires_at" IS NOT NULL
   OR "refresh_token_expires_at" IS NOT NULL;
