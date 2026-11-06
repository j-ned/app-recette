---
name: angular-routing-patterns
description: Patterns de routing Angular 22+ pour guards, flux de remédiation et stratégie de chargement — récupérer l'URL complète demandée dans un guard fonctionnel, le pattern returnUrl (guard refuse → page de remédiation → retour vers l'intention initiale), et **quelles routes lazy-loader** (lazy par défaut, **route par défaut eager** en import statique, preloading). Déclencher quand on implémente ou teste un guard (`CanMatchFn` — 3ᵉ paramètre `currentSnapshot` obligatoire en v22 — / `CanActivateFn`) qui a besoin de l'URL/des query params demandés, un redirect d'authentification, un paywall, une page d'erreur réseau avec retour, un deep link protégé, ou quand on écrit/modifie un fichier de routes. Couvre aussi les évolutions router Angular 22 (changement de défaut `paramsInheritanceStrategy` à la migration, `Router.currentNavigation()` signal à la place de `getCurrentNavigation()` déprécié, injecteurs de route auto-nettoyés `withAutoCleanupInjectors` — stable en 22.2, ex-`withExperimentalAutoCleanupInjectors` —, `isActive()` signal, `RedirectCommand` levable depuis un guard) et les footguns associés (open redirect, reload-en-place qui piège l'utilisateur, `currentNavigation()` null hors navigation, param parent vu `null` depuis un enfant après v22, route par défaut lazy-loadée).
---

# Angular routing patterns — guards & remédiation

Référence ciblée pour deux besoins récurrents et leurs footguns. Code Angular 22+ : guards fonctionnels, `inject()`, signals. Conventions de nommage et préfixe selon le profil-projet (`.claude/project-profile.md`).

Les deux patterns se combinent : un guard qui **refuse** capture l'URL demandée (Pattern A) pour la passer en `returnUrl` à une page de remédiation qui **y ramène** une fois le blocage levé (Pattern B).

---

## Pattern A — récupérer l'URL complète demandée dans un guard

`CanMatchFn` s'exécute **tôt** (pendant le matching, avant résolution de la route), ce qui le rend idéal pour un guard d'aiguillage/paywall. Deux sources, selon ce que tu cherches :

- **Query params / params / fragment connus au matching** → le 3ᵉ paramètre, `currentSnapshot: PartialMatchRouteSnapshot` (**obligatoire** depuis v22 ; `ng update` migre les guards existants). Il expose `queryParams`/`queryParamMap`, `params`/`paramMap`, `fragment`, `url`, `data` — le sous-ensemble d'`ActivatedRouteSnapshot` connu à ce stade. Avant v22, `CanMatchFn(route, segments)` n'avait **rien** de tout ça : `segments` ne porte que les segments matchés pour *cette* route.
- **L'URL complète demandée** (à sérialiser en `returnUrl`) → le signal `inject(Router).currentNavigation()` : `extractedUrl` est l'`UrlTree` complète (query params inclus). `getCurrentNavigation()` est **déprécié depuis v20.2** — ne l'écris plus.

```ts
import { inject } from '@angular/core';
import { CanMatchFn, Router } from '@angular/router';

export const paidModuleGuard: CanMatchFn = (route, segments, currentSnapshot) => {
  const router = inject(Router);

  // Query params connus au matching :
  const plan = currentSnapshot.queryParamMap.get('plan');
  // URL complète réellement demandée (avec query params) :
  const requested = router.currentNavigation()?.extractedUrl;
  const requestedPath = requested ? router.serializeUrl(requested) : '/';

  // … logique d'autorisation …
  return true;
};
```

| Tu veux… | Champ |
| --- | --- |
| un query param / param / fragment dans un `CanMatchFn` | `currentSnapshot.queryParamMap` / `.paramMap` / `.fragment` |
| l'URL demandée (avec query params), avant redirects internes | `router.currentNavigation()?.extractedUrl` |
| l'URL d'origine telle que tapée | `router.currentNavigation()?.initialUrl` |
| sérialiser une `UrlTree` en `string` | `router.serializeUrl(urlTree)` |
| reparser une `string` en `UrlTree` | `router.parseUrl(str)` |

**Footgun** : `currentNavigation()` vaut `null` **hors** d'une navigation en cours. Dans un guard, on est par définition en pleine navigation → non-null. Mais ne mémoïse pas le résultat ailleurs et ne le lis pas depuis un service hors cycle de navigation (pour **réagir** à l'état de navigation, c'est un signal : `computed(() => !!router.currentNavigation())`). Toujours prévoir le fallback `?? '/'`.

**Quand préférer `CanActivateFn`** : si tu n'as pas besoin de t'exécuter avant la résolution de route, `CanActivateFn(route, state)` te donne `state.url` directement, sans passer par `currentNavigation()` — plus simple et plus testable. Réserve `CanMatchFn` aux cas où l'aiguillage doit décider *quelle* route matcher (variantes de composant, lazy chunk conditionnel, paywall avant chargement).

---

## Pattern B — flux returnUrl (guard refuse → remédiation → retour)

Flux réutilisable : login, ré-authentification, paywall, erreur réseau, deep link protégé. Le guard refuse l'accès, redirige vers une page de remédiation en **capturant l'intention initiale** dans un query param `returnUrl` ; la page, une fois le blocage levé, **renavigue vers cette intention**.

### 1. Le guard refuse en renvoyant une `UrlTree` (pas un `boolean`)

Un guard qui retourne une `UrlTree` déclenche la redirection atomiquement — pas de `router.navigate()` impératif suivi d'un `return false` (qui crée une fenêtre d'état incohérent).

```ts
export const authGuard: CanMatchFn = () => {
  const router = inject(Router);
  const auth = inject(AuthStore);

  if (auth.isAuthenticated()) return true;

  const requested = router.currentNavigation()?.extractedUrl;
  return router.createUrlTree(['/login'], {
    queryParams: { returnUrl: requested ? router.serializeUrl(requested) : '/' },
  });
};
```

### 2. La page de remédiation ramène vers `returnUrl`

```ts
@Component({
  selector: 'app-login-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" (click)="signIn()">Se connecter</button>
  `,
})
export default class LoginPage {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly auth = inject(AuthStore);

  async signIn(): Promise<void> {
    await this.auth.signIn();
    const raw = this.route.snapshot.queryParamMap.get('returnUrl') ?? '/';
    await this.router.navigateByUrl(safeInternalUrl(raw, this.router));
  }
}
```

### 3. Garde anti open-redirect (obligatoire)

Un `returnUrl` vient de l'URL → c'est une **entrée non fiable**. Sans contrôle, un attaquant forge `/login?returnUrl=https://evil.tld` et ta page renvoie l'utilisateur authentifié vers un site externe (open redirect, vol de session via phishing). N'accepte **que** des chemins internes relatifs.

```ts
import { Router, UrlTree } from '@angular/router';

function safeInternalUrl(raw: string, router: Router): UrlTree | string {
  // Refuse absolu/externe : doit commencer par un seul '/', jamais '//' (protocol-relative).
  if (!raw.startsWith('/') || raw.startsWith('//')) return '/';
  try {
    return router.parseUrl(raw);
  } catch {
    return '/';
  }
}
```

---

## Stratégie de chargement des routes

**Lazy par défaut, route par défaut eager.** Le réflexe `loadComponent: () => import('./xxx-page')` est le bon pour *presque* toutes les routes — mais pas pour la **route par défaut** (le `path: ''` **au niveau racine**, ou la **cible** de son `redirectTo`) : son chunk est sur le **chemin critique du premier rendu**. La lazy-loader ajoute un aller-retour réseau *après* le bundle principal avant de pouvoir peindre quoi que ce soit — LCP dégradé pour zéro gain (ce chunk est nécessaire à 100 % des démarrages). C'est la reco Angular officielle : ne pas lazy-loader la route par défaut.

```ts
import HomePage from './home/home-page';   // eager — import statique, la page reste `export default`

export const routes: Routes = [
  { path: '', component: HomePage },                                  // route par défaut : EAGER
  { path: 'produits/:id', loadComponent: () => import('./product/product-page') }, // le reste : lazy
];
```

- **La convention `export default` n'impose pas le `import()` dynamique** : un default export s'importe statiquement (`import HomePage from './home-page'`) — la page par défaut garde sa forme `export default class HomePage`.
- **Périmètre exact** : la règle vise la route initiale **racine**. Un `path: ''` *enfant* d'un parent déjà lazy est légitime en lazy (il vit dans le chunk du parent). Si la racine est `{ path: '', redirectTo: 'home' }`, c'est **la cible** (`home`) qui est la route par défaut de fait → eager.
- **Preloading = curseur intermédiaire, pas un correctif de la route par défaut.** `provideRouter(routes, withPreloading(PreloadAllModules))` télécharge les chunks lazy en idle *après* bootstrap — parfait pour accélérer les navigations suivantes sans gonfler le bundle initial (stratégie custom si l'app est grosse). Mais la navigation **initiale** n'en bénéficie pas : elle attend son chunk *avant* le premier rendu. Le preloading complète la règle, il ne la remplace pas.
- **SSR/prerender ne dispense pas** : le HTML arrive rendu du serveur, mais l'hydratation et l'interactivité attendent le chunk de la route — la route par défaut lazy retarde le Time-to-Interactive même en SSR.

---

## Angular 22 — évolutions router

- **🔴 `paramsInheritanceStrategy` — le défaut a changé (footgun de migration).** En v22, la stratégie d'héritage des paramètres en **routes imbriquées** bascule : `paramMap`/`data` d'une route enfant ne résolvent plus la même chose qu'avant. Un guard/résolveur/composant enfant qui lit un **param du parent** peut soudain le voir `null` (ou l'inverse) après `ng update`. Restaure l'ancien comportement explicitement :
  ```ts
  import { provideRouter, withRouterConfig } from '@angular/router';
  provideRouter(routes, withRouterConfig({ paramsInheritanceStrategy: 'emptyOnly' }));
  ```
  Audite tout lecteur de param parent depuis un enfant avant de migrer — bug silencieux, vert au compile.
- **Injecteurs de route auto-nettoyés** : `provideRouter(routes, withAutoCleanupInjectors())` (**stable depuis 22.2** ; s'appelait `withExperimentalAutoCleanupInjectors()` en 21.1–22.1 — renomme-le à la montée de version) détruit l'`EnvironmentInjector` d'une route — **et les services providés à son niveau** — à la sortie de la route. C'est le bon support pour une **facade instance-scopée à un écran** (cf. doctrine store/facade de `angular-expert`) : providers **scopés-route**, durée de vie = durée de la route. **Footgun** : c'est un **opt-in** ; sans lui, un service providé au niveau route **survit** après la sortie (fuite d'état/mémoire — l'instance d'écran précédent persiste).
- **`isActive()` signal** : `isActive(url, router, matchOptions?)` (`@angular/router`) renvoie un `Signal<boolean>` — compose-le dans un `computed` plutôt qu'un `router.isActive(url, opts)` impératif relu à la main. `matchOptions` (`IsActiveMatchOptions` : `paths`, `queryParams`, `matrixParams`, `fragment`) remplace le booléen `exact` fragile.
- **`Router.currentNavigation()`** (signal, v20.2+) remplace `getCurrentNavigation()`, **déprécié** — cf. Pattern A.
- **`RedirectCommand` levable** (22.2) : un guard, un résolveur **ou une resource de route** peut `throw new RedirectCommand(router.parseUrl('/login'))` — le router l'intercepte comme une redirection. Utile au fond d'une fonction utilitaire appelée par le guard ; au niveau du guard lui-même, **retourner** une `UrlTree`/`RedirectCommand` reste la forme lisible (Pattern B.1).
- **`withRouterResources()`** (22.2, **developer preview**) : une route déclare `resources: (ctx) => ({ … httpResource … })`, alternative réactive aux résolveurs (`nonBlocking()` pour ne pas bloquer la navigation). Preview ⇒ pas de migration de résolveurs existants sans décision `architect`.

---

## Footguns critiques

- **🔴 Le retour/retry ne doit JAMAIS être `window.location.reload()`.** Sur une page de remédiation (erreur réseau, paywall, login), un bouton « Réessayer » implémenté en `window.location.reload()` **recharge la page de remédiation elle-même** → l'utilisateur est **coincé indéfiniment** sur l'écran d'erreur. Le retour se fait **toujours** par `router.navigateByUrl(returnUrl)` vers l'intention initiale. Bug vécu, invisible aux tests qui n'asservissent que « la page d'erreur s'affiche » — d'où le point suivant.
- **🔴 Open redirect** : tout `returnUrl` issu d'un query param passe par `safeInternalUrl` (cf. Pattern B.3). Jamais `navigateByUrl(rawReturnUrl)` directement.
- **🟡 `currentNavigation()` null hors navigation** : valide uniquement dans un guard/résolveur pendant la navigation. Fallback `?? '/'` systématique.
- **🟡 API dépréciée recopiée** : `getCurrentNavigation()` (déprécié v20.2) ou `withExperimentalAutoCleanupInjectors()` (renommé en 22.2) repris d'un vieux snippet. Écris `currentNavigation()` / `withAutoCleanupInjectors()`.
- **🟡 `boolean` + `navigate()` impératif** au lieu de retourner une `UrlTree` : crée une double navigation et une fenêtre d'incohérence. Retourne la `UrlTree`.
- **🟡 Route par défaut lazy-loadée** : `path: ''` racine (ou la cible de son `redirectTo`) en `loadComponent`/`loadChildren` → aller-retour réseau sur le chemin critique du premier rendu (cf. § Stratégie de chargement). Import statique.

---

## Tests (cf. conventions `qa`)

- **Teste le bout du comportement, pas seulement l'arrivée.** Asserte **et** « le guard refusé redirige vers `/login?returnUrl=…` » **et** « le bouton de la page de remédiation renavigue effectivement vers `returnUrl` ». Un test vert sur la seule arrivée laisse passer le footgun `reload()` ci-dessus.
- Fournis un `Router` réel via `provideRouter([])` dans les `providers` du `render(...)` ; ne stub pas `{ navigate: vi.fn() }` seul si un template binde `routerLink`. Pour asserter une navigation : `vi.spyOn(TestBed.inject(Router), 'navigateByUrl')` après le `render(...)`.
- Cas open-redirect à couvrir explicitement : `returnUrl=https://evil.tld` et `returnUrl=//evil.tld` doivent retomber sur `/`.
- Paramètre les variantes de `returnUrl` via `it.each`, pas une boucle `for` génératrice de `it`.
