# Profil-projet AAK — RecetteFlix (`app-recette`)

> Généré par `/aak-init-profile`. Adapté à la main si besoin.
> Les 6 agents AAK lisent ce fichier à chaque invocation.

## Projet & langue

- **Nom du projet** : `RecetteFlix` (projet Angular `app-recette`). Nom de marque provisoire :
  rebranding prévu avant mise en public.
- **Langue des livrables** (specs, ADRs, rapports) : `français`. Identifiants de
  code et noms de patterns établis restent en VO.

## Gestionnaire de paquets & commandes canoniques (gates)

- **Gestionnaire** : `pnpm`, version `≥ 12.3.4` (champ `packageManager`). Binaire installé :
  `pnpm exec <cmd>` ; ad-hoc : `pnpm dlx <pkg>`. **Aucune** autre commande
  ne franchit les gates. Gate agrégée : `pnpm check` (format, typecheck, lint, tests front +
  serveur, build) — c'est elle que la CI exécute.
- **test** (source de vérité du typecheck) : `pnpm typecheck && pnpm test && pnpm test:server`
  — `pnpm typecheck` type-checke `tsconfig.app.json`, `tsconfig.spec.json` (specs incluses) et
  `tsconfig.server.json` ; `pnpm test` = `ng test --no-watch` (Vitest via `@angular/build:unit-test`) ;
  `pnpm test:server` = Vitest Node sur `server/**/*.spec.ts`.
- **lint** : `pnpm lint` (`eslint .`, zéro warning, zéro erreur) ; format : `pnpm format:check`.
- **Linter TS/JS** (pilote quel préréglage AAK est câblé) : `eslint` (flat config
  `eslint.config.js` : typescript-eslint `strictTypeChecked` + angular-eslint TS/templates/a11y,
  lint typé via `projectService`).
- **build** : `pnpm build` (`ng build`, bundle prod). N'est **pas** la source de vérité des
  types (l'app-tsconfig exclut les specs).
- **invalidation cache** : `pnpm ng cache clean`. **Système(s) de cache concerné(s)** :
  `.angular/cache` (build Angular / esbuild). Le cache Vitest n'est pas persistant entre runs CI.

## Stack & bibliothèques (choix structurants)

- **Version Angular & détection par défaut** : major `22` (22.2). **Détection de changement par
  défaut du projet** : `OnPush (projet Angular 22+ créé neuf, CLI 22.2.6)` — ne pas écrire
  `changeDetection` explicitement.
- **État partagé** : `NgRx Signals (@ngrx/signals), non installé à ce jour`. **Seuil de promotion
  en store** : partagé entre 2+ composants non liés. Sous le seuil : signals locaux / services.
- **Coordinateur de feature (facade)** : naming : suffixe `Facade`, jamais `Store` ; portée :
  `<aucune convention établie>` (aucune facade dans le code à ce jour).
- **Gateway / port (frontière d'I/O)** : naming : classe abstraite `<Domaine>Gateway` (port
  injectable) + implémentation préfixée par le mécanisme (`HttpRecipeGateway`) ; jamais
  `Store`/`Facade`. Côté serveur, les ports sont des interfaces injectées dans `createApp(deps)`
  (`RecipeStore`, `RateLimiter`).
- **Validation aux frontières** : `Zod 4` (réponses HTTP, lectures storage, ponts form→modèle,
  corps/params/query Hono via `@hono/zod-validator`, variables d'env, lignes DB).
- **Persistance** : backend REST Hono + PostgreSQL 18 (VPS, Docker) via Drizzle ORM et `pg` (migrations versionnées
  `server/db/migrations`, appliquées par `pnpm db:migrate`) ; côté front, `localStorage` (favoris
  invités, profil actif). Backend/auth : `oui — API Hono ; auth Better Auth à venir
  (email + mot de passe, Google OAuth, lien magique ; écriture réservée à l'auteur ; favoris par
  utilisateur)`.
- **Async / réactivité** : `httpResource()`/`resource()` ou service + `toSignal` d'abord ; pas de
  `subscribe()` manuel sans `takeUntilDestroyed()` ; RxJS réservé aux vrais flux.
- **Cross-platform** : `aucun` (web ; déploiement Docker sur VPS, cf. `docs/deploiement.md`).
- **Forme des modèles** : `type` ; dérivation depuis le schéma de validation :
  `z.infer<typeof Schema>` — les schémas de `src/app/core/models/*.model.ts` sont la source unique,
  partagée front/API.
- **Immutabilité (immuable par défaut)** : `strict`.

## Naming & arborescence

- **Nommage des fichiers** : pas de suffixe `.component.`/`.service.` imposé sur les nouveaux
  fichiers de composant (`navbar.ts`), templates inline ; classes de composant sans suffixe
  `Component` dans le code neuf.
- **Préfixe sélecteur** : `app`.
- **Pages de feature** : `src/app/features/<x>/ui/*-page.ts` (cible) ; l'existant
  `src/app/components/**` est hérité et sera migré.
- **DS / primitives partagées** : `src/app/shared/ui/**` (cible ; n'existe pas encore).
- **Domaine pur** (logique testable hors UI) : `src/app/features/<x>/domain/**` ; transverse
  dans `src/app/core/**`. Infra (gateways HTTP) : `src/app/features/<x>/infra/**`. Serveur :
  `server/**` (logique pure séparée des handlers, ex. `parseRecipeHtml`).
- **Seuils d'altitude composant** : défauts universels (250 LOC / 150 l. template / 6 deps).

## Styling & design system

- **Règle styling** : Tailwind CSS v4 (classes utilitaires), thème sombre.
- **Localisation des styles** : classes Tailwind dans les templates inline ; styles globaux dans
  `src/styles.css`.
- **Nom du DS / palette** : `<aucun>`.
- **Tokens-clés** : `<aucun>`.
- **Cible & viewport de référence** : web responsive mobile-first, 375×667.
- **Tokens cross-platform** (safe-area, gestes) : `aucun`.

## Tests

- **Framework** : Vitest (front : `@angular/build:unit-test` + jsdom ; serveur : Vitest Node,
  `app.request()` Hono, PGlite pour Postgres réel en process).
- **Régime zone** : `zoneless` (`zone.js` absent des dépendances).
- **Frontières d'I/O** (seuls fakes légitimes — liste **fermée**) : réseau sortant (sites
  importés, fournisseurs OAuth, envoi d'emails), horloge/timers (`Clock` injectée côté serveur),
  source d'aléa / génération d'UUID, stockage navigateur (`localStorage`, IndexedDB). La base
  Postgres n'est **pas** une frontière doublable : elle tourne pour de vrai via PGlite.
- **Statut des adapters in-memory / fakes de persistance** : `implémentation runtime` — le store et
  le limiteur mémoire du serveur servent en dev quand `DATABASE_URL` est vide ; testés par les
  suites de contrat partagées avec Postgres (`server/store.spec.ts`, `server/rate-limit.spec.ts`).
- **Carve-out unitaire direct** : schémas Zod, `server/safe-fetch.ts` (politique d'adresse),
  parsing pur de l'importer, `parseEnv`, domaine pur `features/*/domain/**`.
- **Mutation (pouvoir de détection de la suite)** : `stryker, sur les fichiers du diff (composants
  compris)`. Advisory.
- **Commande de mutation** : `<à câbler>` — StrykerJS n'est pas encore installé (dépendance du
  projet, câblage via la skill `angular-mutation-testing`). Tant que ce champ est vide, l'étape est
  sautée et tracée.
- **Property-based (tests par propriétés)** : `off`.
- **Projet de test visuel** (DOM réel, navigateur) : `aucun`.
- **Glossaire domaine / builders** : `Recipe`, `CreateRecipeInput` (construits dans plusieurs specs :
  `server/app.spec.ts`, `server/store.spec.ts`, `src/app/core/services/recipe.service.spec.ts`).
- **Exemple Router-en-test stable** : `aucun` (aucune route à ce jour).

## Revue UI/design (optionnelle)

- **Outil de scoring visuel** : `aucun`.
- **Chemin du bundle compilé** : `dist/app-recette/browser`.
- **Composants à forte interaction tactile** : `app-row-slider` (défilement horizontal),
  `app-cooking-mode`.

## Livraison & réversibilité (blast radius)

- **Réversibilité d'un déploiement** : `continu` pour le code (image Docker précédente redéployable) ;
  **irréversible** pour les migrations de données appliquées en production.
- **Monitoring d'erreurs runtime** : aucun (journaux `docker compose logs` ; à mettre en place).
- **État persistant / migrations** : PostgreSQL (migrations Drizzle — rejouées depuis zéro par le job CI
  `postgres`, et sur une restauration de la sauvegarde avant prod, expand → migrate → contract) ; `localStorage` front
  (`recetteflix_favorites_v1`, `recetteflix_custom_recipes_v1`, `recetteflix_active_profile_v1`).

## Revue de PR indépendante (`pr-reviewer`, via `/aak-pr-review`)

- **Chemins critiques** : `server/auth/**`, `src/app/features/auth/**`, `server/safe-fetch.ts`,
  `server/rate-limit.ts`, `server/db/**`, `server/app.ts`, `server/env.ts`, `server/problem.ts`.
- **Frontières architecturales** :
  - `src/app/features/*/domain/** ne dépend pas de @angular/*, ni de infra/**, ni de ui/**`
  - `src/** n'importe pas server/**`
  - `src/app/core/** ne dépend pas de src/app/features/**`
  - `src/app/shared/ui/** n'accède ni au HTTP ni au storage`

## Politique commentaires (archéologie interdite)

- **Pattern grep d'archéologie** : `ADR-[0-9]|spec [0-9]{3}|§ ?[A-Z]|ajouté pour|avant on`.
- **Règle** (rappel — universelle) : par défaut **aucun** commentaire ; seul
  légitime = **une ligne** de WHY intemporel non-évident. Interdits : numéro de
  spec/ticket, réf ADR/§, récit de diagnostic/rétro, « ajouté pour X », le QUOI,
  le bloc narratif.
- **Garde-fou `pre-commit`** : `aucun` dans le dépôt ; hook global `~/.claude/hooks/guardrails.mjs`
  côté agent (refuse les contournements de typage/lint sans `guardrail-allow: <raison>`).

## Patterns projet (respectés ; signalés en finding si violés)

- Schémas Zod comme source unique des types (`z.infer`), partagés front/API via
  `src/app/core/models`.
- Port abstrait `<X>Gateway` injecté côté front ; côté serveur, dépendances injectées dans
  `createApp(deps)` (aucun singleton de module dans la logique testée).
- Erreurs HTTP au format RFC 9457 (`problem()` de `server/problem.ts`) ; échecs attendus typés
  (`ImportFailure`) ; jamais de message interne renvoyé au client.
- Toute implémentation d'un port de persistance passe la suite de contrat partagée (mémoire +
  Postgres via PGlite, migrations appliquées depuis zéro).
- Horloge injectée (`Clock`) pour toute logique dépendante du temps.

## Outillage intake (`intake-auditor`, dimensions 1/5/10)

- `pnpm dlx madge --circular --extensions ts src server` ;
  `pnpm dlx knip` ;
  `pnpm dlx depcheck` ;
  `pnpm audit --prod`. Dégradation propre si un outil échoue.
- **CI/CD** (GitHub Actions) : workflows `.github/workflows/**` (`ci.yml` exécute
  `pnpm install --frozen-lockfile` puis `pnpm check`). Gates **attendus en CI** = les commandes
  canoniques ci-dessus.
