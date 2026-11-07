# ADR-0001 — Intégration de Better Auth dans l'API Hono

- Statut : proposé (spec 001)
- Date : 2026-11-06

## Context

L'API Hono est construite par `createApp(deps)` : toutes ses dépendances (store, limiteur,
horloge, IP client, import) sont des ports injectés, testés en process par `app.request()` avec
Postgres réel via PGlite. L'utilisateur a choisi Better Auth (sessions en cookie `HttpOnly`,
tables dans Neon via Drizzle). Le schéma est versionné par `drizzle-kit` (`server/db/migrations`,
appliqué par `pnpm db:migrate`), driver `drizzle-orm/neon-http` en production — sans transactions.

Vérifié sur better-auth 1.7.18 (`node_modules`) :

- `auth.handler(request: Request): Promise<Response>` et `auth.api.getSession({ headers })` ;
- l'adaptateur Drizzle n'ouvre de transaction que sur les chemins MySQL (`transaction` vaut `false`
  par défaut) → compatible `neon-http` et `pglite` ;
- la CLI `auth migrate` refuse les adaptateurs Drizzle ; seule `auth generate` produit un schéma ;
- l'adaptateur exécute un contrôle de schéma au démarrage du contexte (`checkSchema`).

## Decision

1. Better Auth est enfermé derrière un port `AuthService` (`handler(request)`,
   `getViewer(headers): Promise<Viewer>`), construit par une fabrique unique `createAuth(...)`
   (`server/auth/auth.ts`) et injecté dans `createApp(deps)`. `app.ts` n'importe pas `better-auth`.
2. Montage : `app.on(['GET', 'POST'], '/api/auth/*', (c) => auth.handler(c.req.raw))`, `basePath`
   par défaut (`/api/auth`), `baseURL` = **origine publique du front** (`BETTER_AUTH_URL`), qui
   proxifie `/api` (dev : `http://localhost:4200`).
3. Schéma : tables Better Auth **écrites à la main** dans `server/db/schema.ts` (noms pluriels
   snake_case, cohérents avec `recipes`/`rate_limits`), passées par
   `drizzleAdapter(db, { provider: 'pg', schema: { user: users, session: sessions, account:
accounts, verification: verifications } })`. Migrations générées par `drizzle-kit`, comme le
   reste. `pnpm dlx auth@<version> generate` ne sert qu'à contre-vérifier ; le contrôle runtime de
   l'adaptateur, exercé par les tests PGlite, fait foi.
4. Sans `DATABASE_URL` (dev, CI), `createAuth` utilise `memoryAdapter` (implémentation runtime,
   comme le store mémoire existant). Les parcours d'auth sont testés sur les deux.
5. Réglages figés : `telemetry.enabled: false`, `rateLimit.enabled: false` (cf. ADR-0002),
   `advanced.useSecureCookies` vrai hors étage `local`, `advanced.cookiePrefix` stable
   (indépendant du rebranding), version `better-auth` épinglée exacte.

## Consequences

- Les tests de routes utilisent Better Auth réel (PGlite / mémoire) : aucun faux d'auth, cohérent
  avec la liste fermée des frontières doublables du profil. Seul l'`EmailSender` est doublé.
- Une montée de version de Better Auth qui change le schéma attendu casse les tests au contrôle de
  schéma, avant la prod.
- Les erreurs de `/api/auth/*` gardent le format Better Auth (`{ code, message }`), pas RFC 9457 :
  le front lit les deux formats (`toAppError`). Les 429 de nos limiteurs restent problem+json.
- Better Auth lit `Date.now()` en interne : l'horloge injectée ne couvre pas l'expiration des
  jetons. L'expiration du lien magique se teste en simulant `Date` seule
  (`vi.useFakeTimers({ toFake: ['Date'] })`), les timers restant réels.

## Alternatives considered

- **Instance Better Auth en singleton de module importée par `app.ts`** : rejeté (contraire au
  pattern `createApp(deps)`, rend les tests dépendants de l'environnement).
- **Schéma généré par la CLI Better Auth et commité tel quel** : rejeté comme source — noms
  `user`/`session` singuliers incohérents avec le schéma existant, et `auth migrate` est de toute
  façon inutilisable avec Drizzle. Conservé comme contre-vérification.
- **Kysely adapter + `auth migrate`** : rejeté — deux systèmes de migration sur une même base.
