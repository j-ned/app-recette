---
name: angular-signal-store
description: Doctrine et footguns d'un store `@ngrx/signals` — les deux styles (impératif *method-based* : `withState`/`withComputed`/`withMethods` + `patchState`/`rxMethod` ; et **événementiel** : `@ngrx/signals/events` — `eventGroup` → `withReducer`/`on` → `withEventHandlers` (ex-`withEffects`, renommé en NgRx 21) → dispatch, événements scopés), quand choisir l'un ou l'autre, et comment les tester. Déclencher quand on implémente ou teste un store signals, un flux d'événements, un reducer/handler d'événement (ex-effect), ou qu'on hésite method-based vs événementiel. NE couvre PAS le **seuil de promotion** en store ni la frontière **store vs facade** — ça reste la doctrine des agents (`architect`, `angular-expert`, `code-reviewer`) et du profil ; la skill s'active une fois cette décision prise. Couvre les footguns vécus (événement-commande, `patchState` dans un handler, handler sans `mapResponse`, `withEffects` pré-v21 recopié, portée d'événement ignorée, sur-ingénierie événementielle, `withComputed` mal ordonné, `DeepSignal`).
---

# Angular Signal Store — doctrine & footguns

Référence ciblée pour un store **`@ngrx/signals`** en **Angular 22+**. Deux styles
coexistent : **impératif** (method-based) et **événementiel** (`@ngrx/signals/events`).
Ce skill porte la **doctrine AAK** (lequel choisir, comment structurer, comment
tester) et les **footguns vécus** — pas le tutoriel d'API exhaustif : la liste des
features (`withEntities`, `withLinkedState`, `signalStoreFeature`, …) et les
signatures exactes vivent dans la doc officielle NgRx.

> **Frontière — ce que ce skill ne tranche PAS.** *Faut-il un store ?* et *store ou
> facade ?* sont de la **doctrine d'agent** (`architect` § store/facade,
> `angular-expert` § État partagé, `code-reviewer` : rejet d'une facade suffixée
> `*Store`) paramétrée par le profil (`project-profile.md` : lib d'état, seuil de
> promotion, naming). Ce skill s'active **une fois qu'un store est justifié** et
> répond à *comment le construire*. Le choix method-based vs événementiel est
> **interne** à un store déjà décidé — il ne rejoue pas le seuil.

---

## Porte de version (obligatoire, avant toute recette)

Avant d'écrire quoi que ce soit, **lis le `package.json` du projet** :

- version de `@angular/core` (ce skill vise **Angular 22+**, signals-first, zoneless) ;
- présence et version de **`@ngrx/signals`**, et si `@ngrx/signals/events` est
  disponible (introduit en 19.2, **stable depuis NgRx 21**). Repères de version :
  NgRx **21** renomme `withEffects` → **`withEventHandlers`** (schematic de migration
  fourni) et ajoute les **événements scopés** ; ce skill vise NgRx 21+.

Posture AAK : **orienté dernière version**. Mais **ne présume jamais** — l'API du
plugin events, en particulier, a évolué entre versions (signatures de `on`,
`withReducer`, `withEffects` → `withEventHandlers`). Muet/incertain ⇒ vérifie la signature exacte sur la
**doc officielle NgRx de la version installée**, jamais de mémoire. Les recettes
ci-dessous portent la **doctrine** (rôles, séparation, footguns) — durable ; les
**signatures précises** se confirment contre ton `package.json`.

Pas de `@ngrx/signals` au projet mais un autre conteneur d'état (lib du profil) ⇒
la **doctrine** (événement = fait, transitions isolées, effets au bord) reste
valable ; l'API change.

---

## Doctrine — deux styles, une même altitude

Un SignalStore expose son état en signals (`withState`) et des dérivés
(`withComputed`). Ce qui varie, c'est **comment l'état mute** :

| Style | Forme interne | Quand le préférer |
| --- | --- | --- |
| **Method-based** (impératif) | `withMethods` appelle `patchState` directement ; async via `rxMethod` | store simple, peu de déclencheurs, pas de besoin de découpler « ce qui arrive » de « comment l'état change » |
| **Événementiel** (`@ngrx/signals/events`) | `eventGroup` (faits) → `withReducer`/`on` (transitions) → `withEventHandlers` (bord) → dispatch | plusieurs sources produisent le même fait ; workflow métier riche ; besoin d'audit/DevTools ; effets async décorrélés des transitions |

**Règle de cadrage.** Le style événementiel **n'abaisse pas** le seuil de promotion
en store : on ne fabrique pas un pipeline d'événements pour de l'état **local**
(sur-ingénierie — même famille de défaut qu'une facade mal promue en store). Le
choix se fait *à l'intérieur* d'un store déjà justifié par le plan technique.

Ne mélange pas les deux mondes **sans raison** dans un même store (`rxMethod`
impératif **et** `withEventHandlers` événementiel qui se marchent dessus) : choisis le
style dominant du store, et tiens-t'y.

---

## Style method-based — la forme par défaut

```ts
import { signalStore, withState, withComputed, withMethods, patchState } from '@ngrx/signals';
import { computed, inject } from '@angular/core';

export const CartStore = signalStore(
  { providedIn: 'root' },
  withState<CartState>({ items: [], loading: false }),
  withComputed(({ items }) => ({
    // ✅ un computed ne dépend que d'un state DÉJÀ déclaré au-dessus
    total: computed(() => items().reduce((s, i) => s + i.price, 0)),
  })),
  withMethods((store, gateway = inject(CartGateway)) => ({
    add(item: CartItem): void {
      patchState(store, { items: [...store.items(), item] }); // ✅ maj immuable, partielle
    },
  })),
);
```

- **`patchState` = mise à jour immuable et partielle.** Jamais de mutation d'un
  tableau/objet existant (`store.items().push(...)` casse la réactivité et le
  partage). On recompose (`[...]`, `{...}`).
- **`withComputed` après le state dont il dépend.** L'ordre de déclaration compte :
  un computed qui lit un slice pas encore défini casse au câblage.
- **Async = `rxMethod`** (ou une méthode `async` selon la version) : garde la
  souscription **dans** le store, pas un `subscribe` qui fuit côté composant.
- **`DeepSignal`** : `withState({ user: {...} })` expose `store.user` en `DeepSignal`
  — `store.user.name()` lit le nom **granulairement**, `store.user()` lit tout
  l'objet. Confondre les deux, c'est sur-notifier ou lire la mauvaise granularité.

---

## Style événementiel — `@ngrx/signals/events`

L'intérêt : **découpler** trois responsabilités qu'un appel de méthode fusionne —
*ce qui est arrivé* (événement), *comment l'état change* (reducer), *quel effet de
bord ça déclenche* (handler d'événement — `withEventHandlers`, renommé depuis
`withEffects` pour ne plus se confondre avec `effect()` d'`@angular/core`). Un même
événement peut alimenter **N** reducers **et** N handlers, sans que l'émetteur les
connaisse.

### Le pipeline (shape — signatures exactes → doc de ta version)

```ts
// 1) Les FAITS, source-scopés. Nommés au passé, jamais à l'impératif.
import { eventGroup, type } from '@ngrx/signals/events';

export const cartPageEvents = eventGroup({
  source: 'Cart Page',
  events: {
    opened: type<void>(),
    itemAdded: type<CartItem>(),
  },
});

export const cartApiEvents = eventGroup({
  source: 'Cart API',
  events: {
    loadedSuccess: type<CartItem[]>(),
    loadedFailure: type<string>(),
  },
});
```

```ts
// 2) Les TRANSITIONS : reducers purs. Aucun effet de bord ici.
import { signalStore, withState } from '@ngrx/signals';
import { withReducer, on, withEventHandlers, Events } from '@ngrx/signals/events';
import { inject } from '@angular/core';
import { exhaustMap } from 'rxjs';
import { mapResponse } from '@ngrx/operators';

export const CartStore = signalStore(
  { providedIn: 'root' },
  withState<CartState>({ items: [], loading: false }),

  withReducer(
    on(cartPageEvents.opened, () => ({ loading: true })),
    on(cartApiEvents.loadedSuccess, (items) => ({ items, loading: false })),
    on(cartApiEvents.loadedFailure, () => ({ loading: false })),
    // `on` accepte PLUSIEURS événements pour une même transition :
    // on(cartPageEvents.cleared, authEvents.loggedOut, () => ({ items: [] })),
  ),

  // 3) Le BORD : un handler écoute un fait, fait l'I/O, RÉ-ÉMET un fait.
  //    Il ne patch JAMAIS l'état lui-même. (`withEffects` avant NgRx 21.)
  withEventHandlers((_store, events = inject(Events), gateway = inject(CartGateway)) => ({
    load$: events.on(cartPageEvents.opened).pipe(
      exhaustMap(() =>
        gateway.getAll().pipe(
          mapResponse({
            next: (items) => cartApiEvents.loadedSuccess(items),
            error: (e) => cartApiEvents.loadedFailure(String(e)),
          }),
        ),
      ),
    ),
  })),
);
```

```ts
// 4) Le DISPATCH côté composant : on émet un FAIT, on n'appelle pas une méthode.
import { injectDispatch } from '@ngrx/signals/events';

const dispatch = injectDispatch(cartPageEvents);
dispatch.itemAdded(item); // "l'utilisateur a ajouté un item" — pas "addItem()"
```

### Discipline non négociable

- **Un événement est un FAIT, source-scopé — pas une commande.** `[Cart Page] Item
  Added`, pas `addItem`. Le nom décrit *ce qui s'est passé et où*, pas *quoi faire*.
  Un événement-commande recolle l'émetteur au traitement et tue le fan-out.
- **Les transitions vivent dans les reducers, le bord dans les handlers.** Un handler
  qui appelle `patchState` est un défaut : l'état devient non auditable (deux
  chemins de mutation). Le handler ré-émet un événement (`…Success`/`…Failure`), le
  reducer applique la transition.
- **Chaque handler gère son erreur** (`mapResponse`/`tapResponse`, ou `catchError`
  interne au flux mappé). Une erreur non gérée **tue le stream** du handler — plus
  aucun événement suivant n'est traité (footgun RxJS classique ; pour l'async en
  test, cf. skill `angular-async-testing`).
- **Un handler ré-émet, il ne dispatche pas en boucle** vers son propre événement
  déclencheur (boucle infinie).

### Portée des événements (NgRx 21+)

Par défaut, tout passe par le `Dispatcher` **racine** : un événement est vu par
tous les stores de l'app. Les **événements scopés** bornent ce fan-out :
`provideDispatcher()` dans les `providers` d'un composant/d'une route crée un
dispatcher **local**, et le dispatch choisit sa portée — `self` (défaut : local),
`parent` (remonte au dispatcher parent), `global` (dispatcher racine).

- **Instance d'écran répétable** (deux paniers, deux onglets d'un même éditeur) ⇒
  store providé au niveau composant **+** `provideDispatcher()` : sans lui, l'événement
  d'une instance est traité par **toutes** les instances.
- **Fait réellement applicatif** (déconnexion, changement de langue) ⇒ portée
  `global` explicite, pas un dispatcher local qui l'avale.
- Signature exacte du paramètre de portée → doc NgRx de ta version (porte de version).

### Événementiel vs facade

Le `Dispatcher` racine est partagé : un composant émet un événement *de page*, le store y
réagit. Ça **absorbe souvent** ce qu'une méthode de facade ferait. Mais si le
coordinateur **ne possède pas** l'état (il *front* des use-cases, ré-expose un
`resource()`), il reste une **facade** — nommée selon le profil, **jamais** `Store`
(cf. `angular-expert` / `code-reviewer`). L'événementiel change la plomberie
interne d'un store ; il ne transforme pas une facade en store.

---

## Footguns critiques

- **🔴 Événement-commande.** `loadUsers` au lieu de `[Users Page] Opened`. Recouple
  émetteur et traitement, supprime tout l'intérêt du style événementiel.
- **🔴 `patchState` dans un handler.** Transition d'état hors reducer ⇒ deux sources
  de vérité, flux non auditable. Le handler ré-émet un événement, point.
- **🔴 Handler sans gestion d'erreur.** Pas de `mapResponse`/`tapResponse`/`catchError`
  ⇒ la première erreur **tue le stream** et le store devient sourd aux événements
  suivants, silencieusement.
- **🟡 Sur-ingénierie événementielle.** Un pipeline d'événements pour de l'état
  local ou un store à un seul déclencheur. Renvoi au seuil de promotion (`architect`
  / profil) : sous le seuil, method-based, voire signals locaux.
- **🟡 Collision de noms d'événements.** Événements globaux sans `source`
  discriminant qui se télescopent. Toujours `eventGroup({ source, … })`.
- **🟡 Portée d'événement ignorée.** Un store instancié par écran (providers de
  composant) sans `provideDispatcher()` : l'événement d'une instance mute **toutes**
  les instances. Dispatcher local, ou store root si l'état est vraiment unique.
- **🟡 `withEffects` recopié** d'un exemple pré-NgRx 21 : renommé `withEventHandlers`
  (schematic de migration fourni). Sur NgRx 21+, écris le nouveau nom.
- **🟡 `patchState` mutant.** `store.items().push(x)` au lieu de
  `patchState(store, { items: [...store.items(), x] })`.
- **🟡 `withComputed` mal ordonné.** Un computed qui lit un slice déclaré plus bas.
- **🟡 Mélange method-based + événementiel** sans style dominant assumé dans un même
  store.

---

## Tests (cf. conventions `qa`)

- **Method-based** : appelle la méthode du store → asserte l'état (`store.total()`,
  `store.items()`). Spy sur la **gateway injectée**, pas sur un détail interne.
- **Événementiel — reducers** : dispatche l'événement (via `Dispatcher`) → asserte
  l'état résultant. Teste la **transition**, pas le DOM. Couvre au moins le trio
  `opened` → `loadedSuccess` (état peuplé, `loading` retombe) et `loadedFailure`
  (état d'échec, `loading` retombe).
- **Événementiel — handlers** : émets l'**événement source**, mocke la gateway,
  asserte l'**événement ré-émis** (`…Success` avec la charge attendue, `…Failure`
  sur rejet). Ne teste pas l'appel interne de la gateway comme cible d'assertion —
  la cible, c'est le fait produit.
- **Modèle via le builder du domaine**, jamais un littéral d'objet en **entrée sous
  test** (invariant `qa` — un littéral n'est légitime que comme *valeur attendue*).
- **Async** : les handlers sont asynchrones ⇒ applique le **régime zone** du projet
  via le skill `angular-async-testing` (fake timers du runner + `whenStable()` en
  zoneless ; jamais `fakeAsync` sur un projet zoneless).
- **État protégé** : si le store est `{ protectedState: true }`, un test qui doit
  forcer un état passe par l'API prévue (`unprotected`, selon la version) — vérifie
  contre ton `package.json`.
