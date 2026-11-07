# Mise en production — RecetteFlix

Un seul projet Vercel sert le front Angular (statique) et l'API Hono (fonction Node `api/index.ts`)
sur **la même origine** : les cookies de session restent `SameSite=Lax` et le CSRF repose sur
l'en-tête `Origin` (ADR-0003). Base : Neon, reliée à Vercel par l'intégration officielle.
Migrations : workflow GitHub manuel `Migrations base de données`.

## 1. Comptes et ressources à créer (une fois)

| Ressource                 | Où                                                      | À noter                                                                                                                                                                     |
| ------------------------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Projet Neon               | console Neon, **région Francfort** (`aws-eu-central-1`) | l'id du projet ; la région doit rester alignée sur `regions: ["fra1"]` de `vercel.json` (sinon : modifier les deux)                                                         |
| Projet Vercel             | « Import Git Repository » → `j-ned/app-recette`         | le préréglage Angular est forcé par `vercel.json` ; rien à changer dans les réglages de build                                                                               |
| Intégration Neon ↔ Vercel | marketplace Vercel → Neon, lier le projet               | crée une branche Neon par preview et pose `DATABASE_URL` (poolée) et `DATABASE_URL_UNPOOLED`                                                                                |
| Domaine                   | réglages du projet Vercel → Domains                     | ci-dessous `<domaine>`                                                                                                                                                      |
| Resend                    | domaine d'expédition vérifié (SPF/DKIM) sur `<domaine>` | une clé API restreinte à l'envoi                                                                                                                                            |
| Google OAuth              | Google Cloud Console → client « Application Web »       | URI de redirection : `https://<domaine>/api/auth/callback/google` (et `http://localhost:4200/api/auth/callback/google` pour le dev) ; Google reste **désactivé en preview** |

## 2. Variables d'environnement Vercel

Marquer les secrets en type **Secret**. Une modification ne s'applique qu'aux **nouveaux** déploiements.

| Variable                                    | Production                                         | Preview                                                        |
| ------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------- |
| `DATABASE_URL`                              | posée par l'intégration Neon                       | posée par l'intégration (branche de la preview)                |
| `BETTER_AUTH_SECRET`                        | secret ≥ 32 caractères (`openssl rand -base64 48`) | **un autre** secret ≥ 32                                       |
| `BETTER_AUTH_URL`                           | `https://<domaine>`                                | ne pas poser : déduite de `VERCEL_BRANCH_URL`                  |
| `ALLOWED_ORIGINS`                           | `https://<domaine>`                                | ne pas poser : déduites de `VERCEL_BRANCH_URL` et `VERCEL_URL` |
| `RESEND_API_KEY` / `EMAIL_FROM`             | clé de prod ; `RecetteFlix <noreply@<domaine>>`    | clé dédiée (ou la même, quota partagé) ; même `EMAIL_FROM`     |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | requis                                             | ne pas poser (Google indisponible en preview)                  |

`VERCEL`, `VERCEL_ENV`, `VERCEL_URL`, `VERCEL_BRANCH_URL` sont posées par Vercel : l'étage
(`production` / `preview` / `local`) et la confiance dans `X-Forwarded-For` en découlent. L'API
**refuse de démarrer** hors local si une variable requise manque (message ne citant que les noms).

Activer la **Deployment Protection** (Vercel Authentication) sur les previews.

## 3. GitHub (workflow de migration)

Dans les réglages du dépôt :

- **Variable** `NEON_PROJECT_ID` : l'id du projet Neon.
- **Secret** `NEON_API_KEY` : clé API Neon (création et suppression de branches).
- **Environnement** `production` : **secret d'environnement** `DATABASE_URL_UNPOOLED` = l'URL
  **directe** (non poolée) de la branche de prod. Les _required reviewers_ ne sont pas
  disponibles pour un dépôt privé sur l'offre gratuite : la saisie `MIGRER LA PROD` en tient lieu.

## 4. Première mise en production (dans cet ordre)

1. **Répétition des migrations** : Actions → _Migrations base de données_ → `repetition`. Le job
   crée une branche Neon jetable copiée de la prod, applique les migrations deux fois (la seconde
   ne doit rien changer), puis supprime la branche. Ne pas continuer si ce job échoue.
2. **Migrations en production** : même workflow → `production`, en saisissant exactement
   `MIGRER LA PROD` dans le champ `confirmation` (sinon le job échoue avant toute migration).
3. **Déployer** : fusionner sur `main` (Vercel déploie la production).
4. **Recette sur la production** (voir § 5). En cas d'échec : _Instant Rollback_ du déploiement
   précédent dans Vercel (le schéma reste compatible : toutes les migrations sont additives).
5. **Seed éventuel** des recettes de démonstration : `DATABASE_URL=<url directe> pnpm db:seed`
   depuis un poste de confiance (sans effet sur les ids déjà présents).

Pour chaque PR qui ajoute une migration : la preview utilise une branche Neon créée **avant** la
migration ; appliquer `pnpm db:migrate` sur cette branche (URL dans les variables de la preview)
avant de la tester.

## 5. Recette après déploiement (preview puis production)

- [ ] `GET https://<hôte>/api/health` → `{"status":"ok"}` ; `GET /api/recipes` → 200.
- [ ] `/connexion`, `/inscription` rechargées directement (deep link) → la page s'affiche (fallback SPA).
- [ ] Inscription → email reçu (Resend) → lien → session ouverte (cookie `__Secure-rf.session_token`,
      `HttpOnly`, `Secure`, `SameSite=Lax`).
- [ ] Créer, modifier, supprimer sa recette ; une recette de démo n'offre pas « Supprimer ».
- [ ] Favori en visiteur → connexion → « Ma Liste » conservée.
- [ ] Production seulement : « Continuer avec Google » → consentement → retour connecté.
- [ ] 11 connexions ratées depuis la même IP en une minute → 429.
- [ ] En-têtes : `Strict-Transport-Security`, `X-Content-Type-Options`, `Cache-Control: no-store` sur `/api/*`.
- [ ] Console navigateur : relever les violations `Content-Security-Policy-Report-Only`.

## 6. Après une release stable

- **CSP** : une fois les violations du rapport traitées, passer l'en-tête
  `Content-Security-Policy-Report-Only` en `Content-Security-Policy` dans `vercel.json`.
- **T14 (contract)** : `DROP COLUMN recipes.is_favorite`, dans un déploiement séparé, en suivant
  le même chemin (répétition → production), après la fenêtre de rollback de T1–T13.
- **Monitoring** : activer Vercel Observability (profil projet).

## Points vérifiés et limites

- La règle `/api/:path*` → `/api?__path=:path*` transmet le chemin demandé en query ;
  `server/vercel/api-request.ts` reconstruit l'URL d'origine avant Hono (testé, y compris contre
  `..` et les chemins absolus). Si Vercel conserve déjà le chemin d'origine, la requête passe telle quelle.
- Vercel transpile chaque fichier de la fonction **sans bundling** et le charge en ESM : tout
  import relatif du graphe serveur doit porter son extension `.js`. `tsconfig.server.json` est en
  `NodeNext` (le typecheck refuse un import sans extension) et `pnpm check:vercel-function`
  reproduit ce chargement en local (inclus dans `pnpm check` et donc dans la CI).
- `api/index.ts` exporte `{ fetch }` (signature Web documentée pour le runtime Node de Vercel) ;
  son comportement réel n'est vérifiable qu'au premier déploiement preview (§ 5).
- Pas de SSR : l'app est servie en CSR, les crawlers ne voient pas de contenu rendu.
