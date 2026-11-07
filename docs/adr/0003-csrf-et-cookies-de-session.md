# ADR-0003 — Stratégie CSRF et cookies de session

- Statut : proposé (spec 001)
- Date : 2026-11-06

## Context

CA8 : cookies `HttpOnly`, `Secure` en production, `SameSite` adapté, protection CSRF sur les
écritures authentifiées par cookie, CORS avec credentials limité à `ALLOWED_ORIGINS`. Hypothèse
de déploiement : front et `/api` sur la **même origine** (Vercel ; en dev, proxy `ng serve` →
`:3000` qui conserve l'en-tête `Origin` du navigateur).

Vérifié :

- cookies Better Auth : `httpOnly`, `sameSite: 'lax'`, `path: '/'`, `Secure` + préfixe `__Secure-`
  si `useSecureCookies` (`better-auth/dist/cookies/index.mjs`) ;
- Better Auth valide déjà `Origin`/`Referer` contre `trustedOrigins` sur ses propres routes non
  sûres quand un cookie est présent, ainsi que `callbackURL`/`redirectTo`
  (`api/middlewares/origin-check.mjs`) ;
- `hono/csrf` contrôle `Origin`/`Sec-Fetch-Site` pour les content-types « simples » et pour un
  content-type absent ; `application/json` impose un preflight CORS ;
- `zValidator('json')` sur un content-type non JSON produit un corps vide → 400.

## Decision

1. Cookies : `SameSite=Lax` (défaut Better Auth, compatible avec le retour OAuth Google et
   l'ouverture d'un lien magique depuis un client mail), `HttpOnly`, `Secure` + `__Secure-` hors
   étage `local`, préfixe de nom fixe. Pas de `crossSubDomainCookies`.
2. `trustedOrigins` de Better Auth = `ALLOWED_ORIGINS` (même source que CORS).
3. Sur `/api/*` : `csrf({ origin: allowedOrigins })` de Hono (méthodes non sûres à content-type
   simple ou absent : `Origin` doit être autorisée, sinon 403 problem+json via `onError`).
4. Les écritures JSON reposent sur trois couches : preflight CORS (seules les origines autorisées
   reçoivent `Access-Control-Allow-Origin` + `Allow-Credentials`), `SameSite=Lax` (cookie absent
   d'un POST cross-site), et le validateur JSON (content-type simple ⇒ 400).
5. CORS : `credentials: true`, origine renvoyée uniquement si elle figure dans `ALLOWED_ORIGINS`,
   jamais `*`.
6. Pas de jeton CSRF synchronisé (double-submit) : aucun formulaire HTML natif ne poste vers l'API.

## Consequences

- Aucun en-tête ni jeton à gérer côté Angular ; le front reste sur `HttpClient` standard.
- Testable en process : requêtes forgées avec `Origin` étrangère, content-type `text/plain`,
  `DELETE` sans corps.
- Si l'API passe un jour sur une autre origine que le front, cette ADR est à remplacer
  (`SameSite=None`, jeton CSRF explicite).

## Alternatives considered

- **`SameSite=Strict`** : rejeté — le cookie ne serait pas envoyé au retour de Google ni à
  l'ouverture d'un lien magique depuis un webmail, cassant deux des trois méthodes.
- **Jeton CSRF double-submit** : rejeté — redondant avec l'origine vérifiée + `SameSite=Lax` sur une
  API JSON same-origin ; coût côté front sans gain mesurable.
- **Ne compter que sur `SameSite`** : rejeté — pas de défense en profondeur sur les requêtes
  `text/plain`/sans corps, et `Lax` laisse passer les navigations top-level `GET` (nos `GET` sont
  sans effet de bord, mais la règle doit tenir sans cette hypothèse).
