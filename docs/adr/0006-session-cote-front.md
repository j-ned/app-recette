# ADR-0006 — Session côté front et fin du repli silencieux sur le localStorage

- Statut : proposé (spec 001)
- Date : 2026-11-06

## Context

Le front doit exposer l'état de session en signal (CA10) à des consommateurs non liés (navbar,
guard, pages d'auth, favoris, catalogue). Le profil désigne `@ngrx/signals` pour l'état partagé,
mais la lib n'est pas installée ; le code existant (`RecipeService`, `ProfileService`) utilise des
signaux natifs privés exposés en lecture seule. Better Auth fournit un client
(`better-auth/client`, basé sur `better-fetch` et `nanostores`). `HttpRecipeGateway` se replie
aujourd'hui sur le `localStorage` à toute erreur HTTP, y compris pour les écritures et l'import :
une 401/403/429 y serait enregistrée en local en silence (CA11).

## Decision

1. **`SessionStore`** (`features/auth/session.store.ts`) possède l'état
   `SessionState = loading | anonymous | authenticated(user)`, implémenté en **signaux natifs**
   (signal privé, `computed` publics, aucun `WritableSignal` exposé). Écart au profil assumé :
   trois champs, aucun sélecteur complexe ; on adopte `@ngrx/signals` au premier store qui en
   tirerait un bénéfice réel, et on migre alors aussi celui-ci.
2. La session vit **uniquement dans le cookie `HttpOnly`** côté navigateur : aucune copie du
   jeton ni de l'utilisateur en `localStorage`/`sessionStorage`. L'état est reconstruit par
   `GET /api/auth/get-session` au démarrage (non bloquant ; le guard attend la fin du `loading`).
3. Accès à Better Auth par un **gateway maison** `HttpAuthGateway` (port `AuthGateway`) sur
   `HttpClient`, réponses validées par des schémas Zod partagés (`core/models/session.model.ts`) que
   les tests serveur vérifient aussi — **pas** de `better-auth/client`.
4. **Plus aucun repli local** dans `HttpRecipeGateway` (lecture, écriture, import démo). Les
   erreurs sont converties par `toAppError` (union typée) et montrées via une région live ; une 401
   sur l'API passe la session en `anonymous` (intercepteur). Création et suppression deviennent
   pessimistes (appliquées après la réponse serveur). Le `localStorage` ne sert plus qu'aux
   favoris du visiteur (ADR-0005) et au profil décoratif.

## Consequences

- Le front n'embarque ni `better-fetch` ni `nanostores` ; un seul modèle réactif (signaux).
- Le contrat HTTP de Better Auth est consommé directement : une montée de version qui le change
  doit casser un test (schémas partagés testés des deux côtés).
- Sans API joignable, l'application affiche une erreur au lieu d'un catalogue de démo : c'est
  voulu (une panne ne doit pas se déguiser en contenu).
- Les recettes créées localement par des visiteurs (`recetteflix_custom_recipes_v1`) ne sont plus
  affichées.

## Alternatives considered

- **`better-auth/client`** : rejeté — second client HTTP et second système réactif à ponter vers
  les signaux, hors des intercepteurs Angular.
- **`@ngrx/signals` dès maintenant** : rejeté pour cette spec — dépendance ajoutée pour trois
  champs ; reporté.
- **Session dupliquée en `localStorage` pour un affichage instantané** : rejeté — donnée
  périmable et lisible par tout script, sans gain fonctionnel (l'appel `get-session` est court).
- **Garder le repli en lecture seulement** : rejeté — il masque les pannes et sert des données sans
  `canEdit` fiable.
