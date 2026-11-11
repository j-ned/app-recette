# Mise en production — RecetteFlix

Un seul projet Vercel sert le front Angular (statique) et l'API Hono (fonction Node `api/index.mjs`, bundle de `server/vercel/function.ts`)
sur **la même origine** : les cookies de session restent `SameSite=Lax` et le CSRF repose sur
l'en-tête `Origin` (ADR-0003). Base : Neon, reliée à Vercel par l'intégration officielle.
Migrations : workflow GitHub manuel `Migrations base de données`.

## 1. Comptes et ressources à créer (une fois)

| Ressource                 | Où                                                                                   | À noter                                                                                                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Projet Neon               | console Neon, **région Francfort** (`aws-eu-central-1`)                              | l'id du projet ; la région doit rester alignée sur `regions: ["fra1"]` de `vercel.json` (sinon : modifier les deux)                                                         |
| Projet Vercel             | « Import Git Repository » → `j-ned/app-recette`                                      | le préréglage Angular est forcé par `vercel.json` ; rien à changer dans les réglages de build                                                                               |
| Intégration Neon ↔ Vercel | marketplace Vercel → Neon, lier le projet                                            | crée une branche Neon par preview et pose `DATABASE_URL` (poolée) et `DATABASE_URL_UNPOOLED`                                                                                |
| Domaine                   | réglages du projet Vercel → Domains                                                  | ci-dessous `<domaine>`                                                                                                                                                      |
| Resend                    | domaine d'expédition vérifié (SPF/DKIM) sur `<domaine>`                              | une clé API restreinte à l'envoi                                                                                                                                            |
| Google OAuth              | Google Cloud Console → client « Application Web »                                    | URI de redirection : `https://<domaine>/api/auth/callback/google` (et `http://localhost:4200/api/auth/callback/google` pour le dev) ; Google reste **désactivé en preview** |
| Cloudflare R2 (photos)    | tableau de bord Cloudflare → R2, bucket `recetteflix-img` (WEUR, juridiction **UE**) | voir § 1 bis : bucket **privé**, jeton limité, CORS, cycle de vie `tmp/`                                                                                                    |

## 1 bis. Cloudflare R2 (photos de recettes et de profil)

Les photos sont servies **par l'application** (`https://<domaine>/photos/…`, cache immuable Vercel) :
le DNS de `nedellec-julien.fr` est chez Gandi, donc pas de domaine personnalisé R2. Le bucket reste
**privé** (ni domaine personnalisé, ni URL `r2.dev`).

1. **Jeton d'API** : R2 → _Gérer les jetons d'API_ → _Créer_ → autorisation **Object Read & Write**,
   portée **uniquement** le bucket. Noter l'_Access Key ID_ et le _Secret Access Key_ (affiché une
   seule fois) directement dans Vercel ; ne les écrire nulle part ailleurs.
2. **CORS** (bucket → Paramètres → Politique CORS) — le navigateur n'y fait que des `PUT` :

   ```json
   [
     {
       "AllowedOrigins": ["https://<domaine>"],
       "AllowedMethods": ["PUT"],
       "AllowedHeaders": ["content-type", "if-none-match"],
       "MaxAgeSeconds": 3600
     }
   ]
   ```

   Ne pas ajouter `http://localhost:4200` au bucket de production.

3. **Cycle de vie** (bucket → Paramètres → Règles de cycle de vie) : préfixe `tmp/`, suppression
   après **1 jour** (envois abandonnés ; l'API ne les supprime pas elle-même).
4. **Previews** : sans variables R2, l'envoi de photo y est indisponible (saisie d'URL possible). Pour
   tester l'envoi sur une preview : bucket **distinct** (ex. `recetteflix-img-preview`) avec son
   propre jeton, le même cycle de vie, en CORS l'origine de la preview de la branche, et les
   variables R2 posées en _Preview_ **limitées à cette branche**.

## 2. Variables d'environnement Vercel

Marquer les secrets en type **Secret**. Une modification ne s'applique qu'aux **nouveaux** déploiements.

| Variable                                    | Production                                            | Preview                                                        |
| ------------------------------------------- | ----------------------------------------------------- | -------------------------------------------------------------- |
| `DATABASE_URL`                              | posée par l'intégration Neon                          | posée par l'intégration (branche de la preview)                |
| `BETTER_AUTH_SECRET`                        | secret ≥ 32 caractères (`openssl rand -base64 48`)    | **un autre** secret ≥ 32                                       |
| `BETTER_AUTH_URL`                           | `https://<domaine>`                                   | ne pas poser : déduite de `VERCEL_BRANCH_URL`                  |
| `ALLOWED_ORIGINS`                           | `https://<domaine>`                                   | ne pas poser : déduites de `VERCEL_BRANCH_URL` et `VERCEL_URL` |
| `RESEND_API_KEY` / `EMAIL_FROM`             | clé de prod ; `RecetteFlix <noreply@<domaine>>`       | clé dédiée (ou la même, quota partagé) ; même `EMAIL_FROM`     |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | requis                                                | ne pas poser (Google indisponible en preview)                  |
| `R2_ACCOUNT_ID`                             | identifiant du compte Cloudflare (32 hex, non secret) | idem si bucket de preview, sinon ne pas poser                  |
| `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY` | jeton du bucket de prod (**secrets**)                 | jeton du bucket de preview, sinon ne pas poser                 |
| `R2_BUCKET`                                 | `recetteflix-img`                                     | bucket de preview, sinon ne pas poser                          |
| `R2_PUBLIC_BASE_URL`                        | `https://<domaine>/photos` (sans `/` final)           | `https://<hôte de la preview>/photos`, sinon ne pas poser      |

`VERCEL`, `VERCEL_ENV`, `VERCEL_URL`, `VERCEL_BRANCH_URL` sont posées par Vercel : l'étage
(`production` / `preview` / `local`) et la confiance dans `X-Forwarded-For` en découlent. L'API
**refuse de démarrer** hors local si une variable requise manque (message ne citant que les noms).
Les 5 variables `R2_*` vont ensemble (tout ou rien, à tout étage) et sont **requises en production** ;
`R2_JURISDICTION=eu` pour un bucket en juridiction UE — **requis en production** (`recetteflix-img` est en UE),
sinon ne pas la poser. Sans elle, l'API signe pour l'hôte standard, où R2 répond au pré-vol
CORS « CORS not configured for this bucket » (403) comme pour un bucket inexistant.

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
5. **Seed éventuel** des recettes de démonstration : workflow manuel **Catalogue de démonstration**
   (`db-seed.yml`). D'abord la cible `repetition`, qui crée une branche Neon jetable, y insère le
   catalogue, vérifie qu'un second passage n'insère rien, puis supprime la branche. Ensuite la
   cible `production`, en saisissant exactement `SEEDER LA PROD` dans `confirmation`. Le seed
   n'insère que les recettes sans propriétaire, et un id déjà présent n'est pas modifié.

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
- [ ] Photos (si R2 configuré) : créer une recette avec une photo envoyée → l'aperçu, la
      progression puis la photo dans le catalogue (`/photos/recipes/<id>.webp`, `Cache-Control`
      immuable) ; un fichier non image renommé en `.jpg` est refusé ; supprimer la recette → la photo
      disparaît du bucket ; ajouter puis retirer sa photo de profil.

## 6. Après une release stable

- **CSP** : `connect-src` autorise exactement `'self'` et l'hôte S3 du compte R2
  (`https://<R2_ACCOUNT_ID>.eu.r2.cloudflarestorage.com` pour la juridiction UE, à modifier si le compte ou la juridiction
  change) ; `img-src` inclut `blob:` pour l'aperçu local. Une fois les violations du rapport traitées, passer l'en-tête
  `Content-Security-Policy-Report-Only` en `Content-Security-Policy` dans `vercel.json`.
- **T14 (contract)** : `DROP COLUMN recipes.is_favorite`, dans un déploiement séparé, en suivant
  le même chemin (répétition → production), après la fenêtre de rollback de T1–T13.
- **Monitoring** : activer Vercel Observability (profil projet).

## Points vérifiés et limites

- La règle `/api/:path*` → `/api?__path=:path*` transmet le chemin demandé en query ;
  `server/vercel/api-request.ts` reconstruit l'URL d'origine avant Hono (testé, y compris contre
  `..` et les chemins absolus). Si Vercel conserve déjà le chemin d'origine, la requête passe telle quelle.
- La fonction est **bundlée au build** par `pnpm build:vercel-function` (esbuild, découpage activé)
  dans `api/_bundle/`, que `api/index.mjs` réexporte. Sans bundle, Node lisait un fichier par module
  à chaque démarrage à froid (environ 1,1 s de chargement, contre 0,2 s). `tsconfig.server.json`
  reste en `NodeNext` (imports relatifs avec extension `.js`) et `pnpm check:vercel-function`
  construit le bundle puis charge la fonction telle que déployée (inclus dans `pnpm check` et la CI).
- `server/vercel/function.ts` exporte `{ fetch }` (signature Web documentée pour le runtime Node de
  Vercel) ; son comportement réel n'est vérifiable que sur un déploiement (§ 5).
- Pas de SSR : l'app est servie en CSR, les crawlers ne voient pas de contenu rendu.
