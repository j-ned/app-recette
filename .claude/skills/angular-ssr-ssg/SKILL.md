---
name: angular-ssr-ssg
description: Doctrine et footguns du rendu serveur Angular — SSR (`@angular/ssr`, rendu par requête), SSG/prerender (routes figées au build) et **rendu hybride par route** (`app.routes.server.ts` : `ServerRoute[]` + `RenderMode.Server`/`Client`/`Prerender`, `getPrerenderParams`, `PrerenderFallback`). Porte l'**hydratation** (`provideClientHydration`, `withEventReplay`, hydratation incrémentale **par défaut en v22** — `withIncrementalHydration()` déprécié, opt-out `withNoIncrementalHydration()` —, `@defer (hydrate …)`), la **platform-safety** (code qui tourne serveur : pas de `window`/`document`/`localStorage` au module load ni sur le chemin serveur ; `isPlatformBrowser`/`afterNextRender` pour le browser-only), le **transfert d'état** (éviter le double fetch — cache HTTP d'hydratation, `TransferState`) et la **DI par-requête** (`REQUEST`/`RESPONSE_INIT`/`REQUEST_CONTEXT`, isolation d'état inter-requêtes). Déclencher quand on active/configure le SSR ou le prerender, quand on choisit le mode d'une route, quand on écrit du code qui doit survivre au rendu serveur (accès DOM/navigateur, cycle de vie), quand on débogue un mismatch d'hydratation (NG05xx), une fuite d'état inter-requêtes, ou un `window is not defined` au build/serveur. NE rejoue PAS la **porte de mode de rendu au service du SEO** (où émettre `<head>`/JSON-LD) → skill `angular-seo` ; ni la doctrine **défensive** (mode de rendu comme fait structurant, interdiction de remplacer un émetteur `<head>` par une API browser-only) → `intake-auditor`/`code-reviewer` ; ni la **stratégie de chargement** (route par défaut eager, TTI) → `angular-routing-patterns`. Couvre les footguns vécus (globale navigateur au module load, mismatch d'hydratation par manip DOM directe / HTML invalide / `Date.now()`/aléatoire, `ngSkipHydration` en cache-misère, singleton mutable partagé entre requêtes, `provideClientHydration` oublié = re-render/flicker, double fetch serveur+client, `@defer` mal hydraté, `withIncrementalHydration()` déprécié recopié).
---

# Angular SSR / SSG — doctrine & footguns

Référence ciblée pour le **rendu serveur** d'une app **Angular 22+** : SSR, SSG
(prerender) et rendu **hybride par route**. Ce skill porte la **doctrine AAK** (quel
mode par route, comment rendre un code sûr côté serveur, comment hydrater sans
mismatch, comment ne pas fuiter d'état entre requêtes) et les **footguns vécus** —
pas le tutoriel d'API exhaustif : les signatures exactes et le catalogue de features
vivent dans la doc officielle Angular (`@angular/ssr`, guide *SSR* / *Hydration* /
*Incremental Hydration*), qui a **beaucoup bougé** (v17 → v19 `provideServerRoutesConfig`
→ v20 `provideServerRendering(withRoutes(...))` → v22 hydratation incrémentale **par défaut**).

> **Frontière — ce que ce skill ne rejoue pas** (renvoi, pas duplication) :
> - **Où émettre le `<head>` / JSON-LD** et la porte de mode de rendu **au service du
>   SEO** → skill `angular-seo`. Là-bas : la conséquence SEO du mode. **Ici** : la
>   mécanique du rendu (hydratation, platform-safety, config serveur, DI par-requête).
>   Les deux se citent ; ne recopie pas les recettes `<head>` ici.
> - **Doctrine défensive** — mode de rendu comme **fait structurant** de l'audit,
>   **interdiction de remplacer un émetteur `<head>`/prérendu par une API browser-only**
>   (`afterNextRender`, `window`, `IntersectionObserver`) → `intake-auditor` (§ I.6,
>   § préservation des contraintes runtime) et `code-reviewer` (§ hydratation/SSR,
>   § burden of proof sur ce qu'on prescrit). Gardes **d'audit/revue** ; ici la
>   doctrine **d'écriture**.
> - **Stratégie de chargement des routes** (route par défaut **eager**, lazy, preloading,
>   impact TTI de l'hydratation) → skill `angular-routing-patterns` (§ Stratégie de
>   chargement). On y renvoie, on ne le duplique pas.

---

## Porte de version & de mode (obligatoire, avant toute recette)

Le SSR Angular a changé d'API à presque chaque majeure. **Avant d'écrire quoi que ce
soit**, lis :

1. **`package.json`** — version d'`@angular/core` (ce skill vise **22+**) et **présence
   d'`@angular/ssr`**. Pas d'`@angular/ssr` ⇒ app **SPA pure** : activer le SSR/SSG est
   une décision d'**architecture** (remonter à `architect`), pas un patch de skill.
2. **Le mode réel**, lu dans la config serveur (`src/app/app.routes.server.ts`,
   `app.config.server.ts`, `angular.json` — clé `prerender`/`ssr`/`server`), **pas**
   supposé. À défaut, `grep` l'artefact : `dist/**/browser/**/*.html` non vide ⇒ des
   routes sont prérendues/SSR.

| Mode | Quand le HTML est produit | Ce qui doit être connu à ce moment |
| --- | --- | --- |
| **SPA / CSR** | jamais côté serveur | rien — tout au runtime navigateur |
| **SSR** (`RenderMode.Server`) | **à chaque requête**, sur le serveur | la donnée par-requête (cookies, user, params) est dispo via la DI serveur |
| **SSG / prerender** (`RenderMode.Prerender`) | **au build**, une fois par route | tout doit être connu **au build** ; le paramétrique passe par `getPrerenderParams` |

Depuis Angular 19+, le mode se déclare **par route** (rendu **hybride**), pas
globalement. C'est le premier réglage à poser.

---

## Pattern A — mode de rendu par route (`app.routes.server.ts`)

Le rendu hybride se configure dans un fichier de **routes serveur** séparé, câblé via
`provideServerRendering(withRoutes(serverRoutes))` (Angular 20+ ; `@angular/ssr`).

```ts
// app.routes.server.ts
import { RenderMode, ServerRoute, PrerenderFallback } from '@angular/ssr';

export const serverRoutes: ServerRoute[] = [
  { path: '', renderMode: RenderMode.Prerender },              // home figée au build
  { path: 'blog/:slug', renderMode: RenderMode.Prerender,      // prerender paramétré
    async getPrerenderParams() {
      const slugs = await loadAllSlugs();                       // build-time
      return slugs.map((slug) => ({ slug }));
    },
    fallback: PrerenderFallback.Server },                       // slug non prérendu → SSR à la volée
  { path: 'compte/**', renderMode: RenderMode.Server },         // dépend du user → SSR par requête
  { path: 'admin/**', renderMode: RenderMode.Client },          // pas d'intérêt à rendre serveur → CSR
];
```

```ts
// app.config.server.ts
import { provideServerRendering, withRoutes } from '@angular/ssr';
import { serverRoutes } from './app.routes.server';

export const serverConfig: ApplicationConfig = {
  providers: [provideServerRendering(withRoutes(serverRoutes))],
};
```

- **Choisis le mode par la nature de la donnée**, pas par réflexe : contenu public
  stable → `Prerender` (le moins cher, servi statique) ; contenu **par-requête**
  (user, cookies, A/B) → `Server` ; écran purement applicatif derrière auth sans
  valeur SEO/LCP serveur → `Client`.
- **`getPrerenderParams` tourne au build** : ce qu'il lit (liste de slugs, IDs) doit
  être disponible **sans serveur applicatif** (fichier, API de build, CMS au build).
  Une route `:param` en `Prerender` **sans** `getPrerenderParams` ne prérend **rien**.
- **`fallback`** décide du sort d'un param non prérendu : `Server` (rend à la volée),
  `Client` (sert le shell + hydrate), `None` (404). Choisis-le explicitement.

---

## Pattern B — hydratation (obligatoire dès qu'il y a du SSR/SSG)

Sans hydratation, Angular **jette le DOM serveur et re-rend tout côté client**
(flash/flicker, perte de l'intérêt du SSR). L'hydratation **réutilise** le DOM
existant. Elle s'active côté navigateur :

```ts
// app.config.ts (config client, partagée)
import { provideClientHydration, withEventReplay } from '@angular/platform-browser';

providers: [
  provideClientHydration(
    withEventReplay(), // rejoue les clics/inputs survenus AVANT la fin de l'hydratation
    // v22+ : l'hydratation incrémentale (`@defer (hydrate …)`) est ACTIVE PAR DÉFAUT.
    // `withIncrementalHydration()` est déprécié ; opt-out : `withNoIncrementalHydration()`.
  ),
];
```

- **`withEventReplay()`** capture les événements utilisateur pendant l'hydratation et
  les rejoue une fois les listeners posés — sinon un clic dans la fenêtre d'hydratation
  est **perdu**.
- **Hydratation incrémentale** (défaut v22 ; avant v22, opt-in `withIncrementalHydration()` —
  désormais **déprécié**, `ng update` le retire) permet le `@defer (hydrate on …)` : un bloc reste
  **dehydraté** (HTML servi, JS non chargé) jusqu'à un déclencheur (`hydrate on
  interaction`, `hydrate on viewport`, `hydrate on idle`, `hydrate never`) — moins de
  JS à l'hydratation initiale. `hydrate never` fige un bloc en HTML statique non
  interactif : légitime pour du contenu inerte, **piège** sur un bloc qui a des
  bindings actifs.
- **Transfert d'état / anti double-fetch.** `provideClientHydration` active par défaut
  un **cache de transfert HTTP** : les requêtes `HttpClient` faites au rendu serveur
  sont sérialisées dans le HTML et **réutilisées** à l'hydratation, au lieu d'être
  refaites côté client (double fetch = flicker + charge). Règle-le avec
  `withHttpTransferCacheOptions(...)` (ou `withNoHttpTransferCache()` pour couper).
  Pour un état **non-HTTP** calculé au serveur, passe-le via `TransferState`
  (`makeStateKey` / `set` serveur → `get` client) plutôt que de le recalculer.

---

## Pattern C — platform-safety (le code doit survivre au rendu serveur)

Sur SSR/SSG, ton code composant/service **s'exécute dans Node** (pas de `window`,
`document`, `localStorage`, `navigator`). Un accès à une globale navigateur **sur le
chemin serveur** = `ReferenceError` au build (prerender) ou à la requête (SSR).

- **Jamais de globale navigateur au module load** (`const w = window.innerWidth` en
  haut d'un fichier, un service qui touche `localStorage` dans son `constructor`) : ça
  tourne à l'import, **avant** tout garde. Diffère systématiquement.
- **Garde de plateforme** pour le code strictement navigateur :
  ```ts
  import { PLATFORM_ID, inject, afterNextRender } from '@angular/core';
  import { isPlatformBrowser } from '@angular/common';

  const isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  if (isBrowser) { /* localStorage, matchMedia, … */ }
  ```
- **`afterNextRender` / `afterEveryRender`** (`@angular/core`) sont **browser-only par
  design** : ils ne tournent **pas** au rendu serveur ni au prerender. C'est le bon
  outil pour un accès DOM/mesure post-rendu **d'interactivité**… et exactement le
  **mauvais** outil pour produire quelque chose qui doit être **dans le HTML servi**
  (`<head>`, JSON-LD, contenu SEO) — cf. `angular-seo` et la garde `intake-auditor`.
- **Injecte `DOCUMENT`** (`@angular/core` en v20+, sinon `@angular/common`) au lieu de
  la globale `document` : au serveur, c'est le document de rendu, pas un objet absent.
- **Bibliothèques tierces browser-only** (charts, maps, éditeurs qui touchent `window`
  à l'import) : importe-les **dynamiquement** derrière un garde navigateur (`await
  import(...)` dans un `afterNextRender`/branche `isBrowser`), jamais en import statique
  de haut de fichier.

---

## Pattern D — DI par-requête (SSR) & isolation d'état

En SSR, **le serveur rend N requêtes dans le même process**. Deux conséquences.

- **Accès à la requête/réponse** via des tokens injectables (`@angular/core`) :
  `REQUEST` (l'objet requête — cookies, headers, URL), `RESPONSE_INIT` (poser
  status/headers de la réponse — redirections, `404`, `Set-Cookie`), `REQUEST_CONTEXT`
  (contexte applicatif additionnel). Ils sont **`null` côté navigateur** — garde
  toujours l'usage (`inject(REQUEST, { optional: true })`).
  ```ts
  const req = inject(REQUEST, { optional: true });       // null en CSR
  const token = req?.headers.get('cookie');              // auth au SSR
  ```
- **🔴 Aucune mutable partagée entre requêtes.** Un singleton `providedIn: 'root'` avec
  un champ mutable (user courant, panier, cache « du jour ») **fuit d'une requête à
  l'autre** : l'utilisateur A voit l'état de B. Toute donnée **par-requête** vit dans
  un state scopé à la requête (store hydraté depuis `REQUEST`, provider scopé), **pas**
  dans une variable de module ni un champ de service root muté au rendu. C'est le
  footgun SSR le plus grave (fuite de données inter-utilisateurs) et il est **invisible
  en SPA** et en dev mono-requête.

---

## Footguns critiques

- **🔴 Globale navigateur sur le chemin serveur** (`window`, `document`, `localStorage`,
  `navigator` au module load, en `constructor`/init serveur, ou dans un import statique
  d'une lib browser-only) : `ReferenceError` au prerender/à la requête. Garde
  `isPlatformBrowser` ou diffère en `afterNextRender` ; injecte `DOCUMENT`.
- **🔴 État mutable partagé entre requêtes** (singleton root muté, variable de module) :
  fuite inter-utilisateurs en SSR. State scopé requête, hydraté depuis `REQUEST`.
- **🔴 Mismatch d'hydratation** (NG05xx) : le DOM client attendu diverge du DOM serveur.
  Causes vécues : **manip DOM directe** (`nativeElement.innerHTML`, `appendChild`) hors
  du système de rendu ; **HTML invalide** (`<table>` sans `<tbody>`, `<p>` imbriqué,
  `<div>` dans un `<p>`) que le navigateur « corrige » ; **contenu non déterministe**
  au rendu (`Date.now()`, `Math.random()`, `crypto.randomUUID()`, un « il est
  maintenant … ») qui diffère serveur vs client. Rends déterministe, laisse Angular
  manipuler le DOM, valide le HTML.
- **🟡 `ngSkipHydration` en cache-misère** : mettre `ngSkipHydration` sur un composant
  pour **taire** un warning de mismatch masque le bug (ce sous-arbre est re-rendu client
  intégralement) au lieu de le corriger. Réserve-le à une intégration tierce qui manipule
  vraiment le DOM et **ne peut pas** être rendue hydratable ; documente pourquoi.
- **🟡 `provideClientHydration` oublié** alors qu'il y a du SSR/SSG : pas d'erreur, mais
  le client **re-rend tout** (flash de contenu, double travail, perte du bénéfice SSR).
- **🟡 Double fetch serveur + client** : la même requête HTTP refaite à l'hydratation
  parce que le cache de transfert est coupé/contourné (fetch hors `HttpClient`, ou
  `withNoHttpTransferCache`). Passe par `HttpClient` (cache par défaut) ou `TransferState`.
- **🟡 `@defer` mal hydraté** : l'hydratation incrémentale étant active par défaut en v22,
  un `hydrate never` sur un bloc **interactif** le fige mort. Choisis le déclencheur
  `hydrate` selon l'interactivité réelle du bloc. Si le projet a posé
  `withNoIncrementalHydration()`, les déclencheurs `hydrate` sont inertes : le `@defer`
  rendu serveur s'hydrate comme le reste.
- **🟡 `withIncrementalHydration()` recopié** d'un snippet pré-v22 : déprécié (c'est le
  défaut). Ne l'ajoute pas ; retire-le à la montée de version.
- **🟡 Route `:param` en `Prerender` sans `getPrerenderParams`** : ne prérend aucune
  instance → 404/fallback silencieux au build. Fournis les params, ou choisis `Server`.

---

## Tests & verify (cf. `qa`, skill `verify`)

- **La preuve est sur l'artefact/le serveur, pas sur un test de composant SPA jsdom.**
  Un `render()` en jsdom tourne côté « navigateur » : il **ne prouve rien** du rendu
  serveur, ni de l'hydratation, ni de la platform-safety. Comme pour `angular-seo`, le
  faux positif est un test vert sur un comportement qui casse en prod SSR.
- **Prerender/SSR réel** : build (`ng build` avec prerender) ou serve SSR, puis
  vérifie l'artefact — `grep` le HTML prérendu pour le contenu attendu, `curl` la route
  SSR et inspecte le HTML **avant JS**. Compte les routes prérendues (miroir du contrôle
  `intake-auditor` sur `dist/**/browser/**/*.html`).
- **Console d'hydratation propre** : lance l'app hydratée (skill `verify` / commande du
  profil, p. ex. `pnpm run start:ssr` / `start:ssg`) et **assert zéro warning NG05xx**
  dans la console. Un mismatch ne casse pas toujours l'écran — il se lit dans la console.
- **Code platform-gardé** : teste la branche serveur **et** la branche navigateur (fournis
  `PLATFORM_ID` = `'server'` puis `'browser'`), pour prouver qu'aucun chemin ne touche une
  globale absente côté serveur.
- **Isolation inter-requêtes** : sur un state par-requête, un spec qui rend deux requêtes
  successives avec des `REQUEST` différents et assert qu'aucun état de la première ne fuit
  dans la seconde (le footgun 🔴 le plus coûteux, sinon invisible).
