# ADR-0002 — Limitation de débit des routes d'auth par le limiteur Postgres existant

- Statut : proposé (spec 001)
- Date : 2026-11-06

## Context

CA7 exige de limiter par IP la connexion, l'inscription et la demande de lien magique ; la
décision utilisateur impose de réutiliser `server/rate-limit.ts` (fenêtre fixe, upsert atomique
dans `rate_limits`, IP client injectée `clientIp`, horloge injectée, réponse 429 problem+json avec
`Retry-After`).

Better Auth 1.7.18 embarque son propre limiteur (vérifié dans `init-options.d.mts`) : activé par
défaut **en production seulement**, stockage `memory` par défaut (un compteur par instance
serverless, donc inefficace sur Vercel), `customStorage` possible via une opération atomique
`consume(key, { window, max })`, IP lue par ses propres en-têtes (`advanced.ipAddress`), erreurs au
format Better Auth.

## Decision

1. `rateLimit: { enabled: false }` dans la config Better Auth, explicitement (évite qu'il
   s'active en production et double-compte).
2. Notre middleware `rateLimit(...)` est posé **avant** `auth.handler` sur des groupes de chemins
   de `/api/auth/*`, avec les mêmes `clientIp` et `clock` que le reste de l'API :
   - bucket `auth` (10/min/IP) : `/sign-in/email`, `/sign-up/email`, `/sign-in/social`,
     `/reset-password` ;
   - bucket `auth-email` (5/min/IP) : `/sign-in/magic-link`, `/request-password-reset`,
     `/send-verification-email`.
     Les lectures (`/get-session`) et les callbacks (`/callback/*`, `/magic-link/verify`,
     `/verify-email`) ne sont pas limités.
3. `advanced.ipAddress` : `disableIpTracking` quand `trustProxy` est faux (une IP issue d'un en-tête
   falsifiable n'est pas stockée dans `sessions.ip_address`) ; sinon `ipAddressHeaders:
['x-forwarded-for']`.

## Consequences

- Une seule politique d'IP et un seul compteur partagé entre instances ; 429 au format RFC 9457
  partout ; testable par `app.request()` comme l'existant.
- La liste de chemins est à maintenir si des plugins Better Auth ajoutent des endpoints sensibles
  (un test énumère les chemins limités).
- Limite par IP seulement : pas de protection contre le credential stuffing distribué ni contre le
  bombardement d'emails d'une adresse depuis plusieurs IP (risque accepté au lancement, cf. spec).
- Les budgets (10 et 5 par minute) parient que les foyers partageant une IP restent sous le seuil.

## Alternatives considered

- **Limiteur intégré avec `customStorage.consume` adossé à `RateLimiter.hit`** : viable
  (atomicité respectée), rejeté pour l'IP lue par Better Auth (politique divergente de `clientIp`)
  et le format d'erreur non RFC 9457.
- **Limiteur intégré avec `storage: 'database'`** : rejeté — seconde table de compteurs et
  sémantique non maîtrisée.
- **Les deux limiteurs** : rejeté — double comptage et deux sources de 429.
