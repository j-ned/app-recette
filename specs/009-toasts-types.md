# 009 — Toasts typés : succès, info, avertissement, erreur

## Description

### Contexte

Les résultats d'action passent par `NotificationStore` (`src/app/core/notifications/`) et
`LiveRegion` (`src/app/shared/ui/live-region.ts`), qui ne connaissent que deux types, `info` et
`error`. Un seul message existe à la fois, le suivant le remplace ; aucun ne disparaît seul ni ne
se ferme. Les succès sont annoncés comme des `info` (fond gris), et plusieurs actions ne disent
rien : création et suppression de recette (seulement un son), ajout et retrait de favori, import
d'une recette par URL.

Les erreurs de formulaire (mot de passe incorrect, champ invalide, refus 4xx d'un formulaire)
s'affichent en ligne sous le formulaire, en `role="alert"`. Ce choix reste.

### Décisions de l'utilisateur (2026-11-10)

- **Périmètre** : chaque **résultat d'action** devient un toast typé, y compris les cas qui n'ont
  aujourd'hui aucun message. Les erreurs de champ et de formulaire **restent en ligne**, sans
  toast en double.
- **Durée selon le type** : succès et info environ 5 s, avertissement environ 8 s, erreur
  **jusqu'à fermeture**. Pause au survol et au focus ; bouton de fermeture et touche Échap sur
  chaque toast.
- **Pile** : 3 toasts au plus ; le plus ancien **qui n'est pas une erreur** part en premier (si les trois sont des erreurs, la plus ancienne) ; un message identique à un toast
  affiché ne s'ajoute pas en double.
- **Position** : en bas à droite sur ordinateur, en bas sur toute la largeur sur mobile (comme
  aujourd'hui), sans recouvrir la barre de navigation ni le menu de profil.

### Critères d'acceptation

- **CA1 — Quatre types** : `success`, `info`, `warning`, `error`, chacun avec sa couleur, une
  icône du sprite (spec 007) et un intitulé accessible qui ne repose pas sur la couleur seule.
  Contraste AA (texte ≥ 4.5:1, icône et bordure ≥ 3:1) sur le fond du toast, en thème sombre.
- **CA2 — Règle de classement** (à appliquer à tout l'inventaire) :
  - `success` : l'action demandée est faite (recette créée, nom mis à jour, favori ajouté…) ;
  - `info` : fait neutre qui n'est pas le résultat direct d'une action réussie (lien envoyé par
    e-mail, déconnexion effectuée…) ;
  - `warning` : l'action n'est pas faite mais l'utilisateur peut la réussir en attendant ou en
    agissant (trop de requêtes, session expirée, conflit à recharger, envoi de photo
    indisponible) ;
  - `error` : échec que l'utilisateur ne résout pas seul (serveur indisponible, réseau, refus
    inattendu).
- **CA3 — Inventaire complet** : chaque appel actuel à `notify` est reclassé selon CA2, et les
  actions sans message en reçoivent un : création, modification, suppression, import de
  recette ; ajout et retrait de favori. Le `## Plan technique` liste message par message
  (texte, type, origine).
- **CA4 — Durée et fermeture** : `success`/`info` se ferment seuls après 5 s, `warning` après
  8 s, `error` reste. Le minuteur se met en pause tant que le pointeur survole le toast ou que le
  focus est dedans, et repart ensuite. Chaque toast a un bouton de fermeture nommé
  (« Fermer la notification ») ; Échap ferme le toast qui a le focus. Fermer ne déplace pas le
  focus ailleurs que vers un élément cohérent.
- **CA5 — Pile** : au plus 3 toasts visibles ; un 4ᵉ retire le plus ancien toast qui n'est pas une erreur (la plus ancienne erreur si les trois en sont) ; un toast de même
  type et même texte qu'un toast affiché n'est pas ajouté (son minuteur repart).
- **CA6 — Annonce** : `success`, `info` et `warning` sont annoncés poliment (`role="status"`),
  `error` de façon assertive (`role="alert"`). Les régions vivantes existent dès le chargement
  (pas créées au moment du message), pour être annoncées par les lecteurs d'écran.
- **CA7 — Mouvement** : l'apparition et la disparition sont animées, sans animation sous
  `prefers-reduced-motion: reduce`.
- **CA8 — Placement** : bas droite (≥ 640 px), bas pleine largeur avec marge de 16 px en
  dessous ; au-dessus des modales existantes (fiche recette, création) sans bloquer les clics
  hors des toasts.
- **CA9 — Non-régression** : les erreurs en ligne des formulaires ne changent pas ; axe sans
  violation ; rendu vérifié au navigateur à 1280 et 375 px, avec les quatre types.

### Hors périmètre

- Bouton d'action dans un toast (« Annuler », « Réessayer »).
- Historique ou centre de notifications.
- Notifications push ou e-mail.

## Plan technique

> Décision transverse (règle de classement, pile et minuteurs dans le store, annonce séparée de
> l'affichage) : cf. ADR-0012. Pas de `CLAUDE.md` à la racine du dépôt : le profil
> `.claude/project-profile.md` et la doctrine globale font foi.

### 1. Architecture

```
appel métier ──notify({ kind, text })──▶ NotificationStore (core, root)
  (ui account, FavoritesStore,             │  état : NoticeStack (pur, notice-stack.ts)
   RecipeService, SessionStore,            │  minuteurs : setTimeout dérivés de l'état
   FavoriteToggle)                         │  notices() / announcement(politeness)
                                           ▼
                                  ToastStack (shared/ui, monté dans app.html)
                                    ├─ 2 régions vivantes sr-only persistantes (status / alert)
                                    └─ <ol> visible ─▶ Toast ×≤3 (icône, texte, fermer)
                                         pointer/focus ──hold/release──▶ store
                                         clic / Échap ──dismiss──▶ store
```

- **Domaine pur** `core/notifications/notice-stack.ts` : toutes les transitions (ajout, dédup,
  éviction, pause, reprise, expiration, annonce) sont des fonctions pures `(stack, …, now) →
stack`. Aucune dépendance Angular, aucun accès à l'horloge : `now` est un paramètre.
- **Store** `NotificationStore` : seul possesseur de la pile (partagée par toute l'app, mutations
  par commandes internes) → reste un **store** au sens du profil, signals natifs (`@ngrx/signals`
  non installé, inutile ici). Il lit `Date.now()` et arme `setTimeout` **à son bord** ; les
  minuteurs ne sont qu'une projection de l'état (`deadline` des toasts en cours).
- **Annonce découplée de l'affichage** : les deux régions vivantes ne contiennent que le texte
  annoncé (« Succès : … »), jamais le bouton de fermeture ; la pile visible n'est **pas** une
  région vivante (pas de `role="status"`/`alert` sur les toasts). Conséquences : chronologie
  visuelle unique (les erreurs ne sont pas regroupées à part), exactement deux `[aria-live]` dans
  le document (contrat déjà testé par `app.spec.ts`), pas de bruit « Fermer la notification »
  lu à chaque arrivée.
- **Composant** : pas de presenter. La seule dérivation non triviale (quelle notice est annoncée)
  vit dans `notice-stack.ts` ; l'apparence par type est une table constante
  (`toast-appearance.ts`). `ToastStack` garde la glue DOM (focus, régions), `Toast` l'interaction
  d'un toast.
- **Landmarks** : aucun `banner`/`main`/`contentinfo` émis. La liste visible est un `<ol
aria-label="Notifications">`, pas un `<section>` nommé (pas de landmark `region` qui
  apparaîtrait/disparaîtrait).
- **`@angular/aria`** : **absent** de `node_modules/@angular` (vérifié : `build cli common
compiler compiler-cli core forms platform-browser router`) et sans primitive toast/live
  region dans son catalogue (widgets composites). Non ajouté : HTML natif + ARIA minimal suffit.

### 2. Fichiers à créer / modifier

| Fichier                                                                                                                                                                                                                         | Rôle                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/core/notifications/notice.ts` (créer)                                                                                                                                                                                  | Types `NoticeKind`, `NoticeMessage`, `Notice`, `HoldReason`, `Politeness` ; tables `NOTICE_DURATION_MS`, `POLITENESS`, `NOTICE_LABEL` (`satisfies`).                          |
| `src/app/core/notifications/notice-stack.ts` (créer)                                                                                                                                                                            | Fonctions pures de la pile (cf. § 3).                                                                                                                                         |
| `src/app/core/notifications/notice-stack.spec.ts` (créer, `qa`)                                                                                                                                                                 | Tests unitaires purs (carve-out domaine pur).                                                                                                                                 |
| `src/app/core/notifications/notification-store.ts` (modifier)                                                                                                                                                                   | Pile, API `notify/dismiss/hold/release`, minuteurs, nettoyage au `DestroyRef`.                                                                                                |
| `src/app/core/notifications/notification-store.spec.ts` (réécrire, `qa`)                                                                                                                                                        | Store + fake timers.                                                                                                                                                          |
| `src/app/core/notifications/testing/shown-notices.ts` (créer, `qa`)                                                                                                                                                             | Lecture de test `shownNotices(store) → { kind, text }[]`, remplace les `current()` des specs existantes.                                                                      |
| `src/app/core/http/failure-message.ts` (modifier)                                                                                                                                                                               | `failureNotice(cause): NoticeMessage` ; `failureMessage = (c) => failureNotice(c).text` conservé (usage en ligne d'`avatar-section`).                                         |
| `src/app/shared/ui/toasts/toast-stack.ts` (créer)                                                                                                                                                                               | `app-toast-stack` : conteneur fixe, 2 régions sr-only, `<ol>` des toasts, réparation du focus.                                                                                |
| `src/app/shared/ui/toasts/toast.ts` (créer)                                                                                                                                                                                     | `app-toast` : un toast (icône, intitulé sr-only, texte, bouton fermer, Échap, pause).                                                                                         |
| `src/app/shared/ui/toasts/toast-appearance.ts` (créer)                                                                                                                                                                          | Table pure `kind → { icon, accent }` (`satisfies Record<NoticeKind, …>`).                                                                                                     |
| `src/app/shared/ui/toasts/toast-stack.spec.ts` (créer, `qa`)                                                                                                                                                                    | Rendu, fermeture, Échap, pause, focus, axe.                                                                                                                                   |
| `src/app/shared/ui/live-region.ts` (supprimer)                                                                                                                                                                                  | Remplacé par `ToastStack`.                                                                                                                                                    |
| `src/app/app.ts`, `src/app/app.html` (modifier)                                                                                                                                                                                 | `<app-live-region />` → `<app-toast-stack />` (même place, après les modales).                                                                                                |
| `src/styles.css` (modifier)                                                                                                                                                                                                     | Keyframes `toast-in`/`toast-out` + classes `.toast-enter`/`.toast-leave` sous `@media (prefers-reduced-motion: no-preference)`.                                               |
| `src/app/shared/ui/icon/icons.manifest.json` (modifier) + `icon-sprite.generated.ts` (régénéré par `pnpm icons:build`)                                                                                                          | 5 icônes (cf. § 7).                                                                                                                                                           |
| `src/app/features/account/ui/{delete-account-section,sessions-section,two-factor-wizard,profile-info-page,reauth-panel,two-factor-section,email-section,avatar-section,linked-accounts-section,password-section}.ts` (modifier) | Reclassement selon l'inventaire § 3.4.                                                                                                                                        |
| `src/app/features/favorites/favorites.store.ts` (modifier)                                                                                                                                                                      | `failureNotice` ; fusion échouée → `warning` ; `toggle` rend un `FavoriteOutcome`.                                                                                            |
| `src/app/features/favorites/ui/favorite-toggle.ts` (modifier)                                                                                                                                                                   | Notifie l'ajout/le retrait avec le titre de la recette.                                                                                                                       |
| `src/app/core/services/recipe.service.ts` (modifier)                                                                                                                                                                            | `failureNotice` dans `send` ; succès création, suppression, import.                                                                                                           |
| `src/app/components/add-recipe-modal/add-recipe-modal.ts` (modifier)                                                                                                                                                            | Retire le bandeau vert `importSuccessMessage` (remplacé par le toast).                                                                                                        |
| `src/app/features/auth/session.store.ts`, `src/app/components/navbar/navbar.ts` (modifier, **sous réserve** Q1)                                                                                                                 | Déconnexion : toast `info` au succès, `failureNotice` à l'échec ; retrait de l'alerte en ligne et de `'sign-out-failed'`.                                                     |
| `docs/adr/0012-notifications-typees-pile-et-annonce.md` (créé)                                                                                                                                                                  | ADR.                                                                                                                                                                          |
| Specs existantes touchées (`qa`)                                                                                                                                                                                                | `app.spec.ts` (régions), `recipe.service.spec.ts`, `favorites.store.spec.ts`, `catalog-page.spec.ts`, `navbar.spec.ts` (si Q1), specs account qui lisent la région de statut. |

### 3. Modèles de données

#### 3.1 Types (`notice.ts`) — immuables, compile-time d'abord

```ts
export type NoticeKind = 'success' | 'info' | 'warning' | 'error';
export type TimedKind = Exclude<NoticeKind, 'error'>;
export type NoticeMessage = { readonly kind: NoticeKind; readonly text: string };
export type HoldReason = 'pointer' | 'focus';
export type Politeness = 'polite' | 'assertive';

type Running = { readonly mode: 'running'; readonly deadline: number };
type Held = {
  readonly mode: 'held';
  readonly remaining: number;
  readonly holds: ReadonlySet<HoldReason>;
};

export type Notice =
  | { readonly id: number; readonly kind: 'error'; readonly text: string } // jamais de minuteur
  | {
      readonly id: number;
      readonly kind: TimedKind;
      readonly text: string;
      readonly timing: Running | Held;
    };

export const NOTICE_DURATION_MS = {
  success: 5000,
  info: 5000,
  warning: 8000,
} as const satisfies Record<TimedKind, number>;
export const POLITENESS = {
  success: 'polite',
  info: 'polite',
  warning: 'polite',
  error: 'assertive',
} as const satisfies Record<NoticeKind, Politeness>;
export const NOTICE_LABEL = {
  success: 'Succès',
  info: 'Information',
  warning: 'Avertissement',
  error: 'Erreur',
} as const satisfies Record<NoticeKind, string>;
export const MAX_NOTICES = 3;
```

- Contrainte **structurelle** « une erreur reste jusqu'à fermeture » encodée dans le type : la
  variante `error` n'a pas de champ `timing`, aucune branche ne peut lui armer de minuteur.
- `held` porte l'ensemble des raisons : survol **et** focus se cumulent, la reprise n'a lieu que
  quand l'ensemble est vide (sortir du survol en gardant le focus ne relance pas).
- Identifiants : entier **monotone** attribué par le store (`#next`, jamais réutilisé, jamais
  aléatoire) — sert de `track` au `@for` et de clé des minuteurs. Un doublon dédupliqué garde son
  id (pas de re-rendu ni de ré-annonce).

#### 3.2 Pile (`notice-stack.ts`, pur)

```ts
export type NoticeStack = {
  readonly notices: readonly Notice[]; // ordre d'arrivée, plus ancien en tête
  readonly announced: { readonly [P in Politeness]: number | null }; // id annoncé par région
};
```

| Fonction                          | Contrat                                                                                                                                                                                                                                                                                                                                                      |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `push(stack, message, id, now)`   | Si une notice de **même `kind` et même `text`** existe : pas d'ajout ; `running` → `deadline = now + durée` ; `held` → `remaining = durée` (raisons gardées) ; `error` → inchangé. Sinon : ajout en queue, si la longueur dépasse `MAX_NOTICES`, éviction de la plus ancienne notice non `error` (à défaut, de la tête), `announced[POLITENESS[kind]] = id`. |
| `dismiss(stack, id)`              | Retire la notice ; si son id était annoncé, la région passe à `null` (pas de repli sur une notice plus ancienne, qui serait ré-annoncée).                                                                                                                                                                                                                    |
| `hold(stack, id, reason, now)`    | `running` → `held { remaining: max(0, deadline − now), holds: {reason} }` ; `held` → ajoute la raison ; `error`/absente → inchangé.                                                                                                                                                                                                                          |
| `release(stack, id, reason, now)` | Retire la raison ; ensemble vide → `running { deadline: now + remaining }`.                                                                                                                                                                                                                                                                                  |
| `expire(stack, now)`              | Retire toutes les notices `running` dont `deadline ≤ now` (même règle d'annonce que `dismiss`).                                                                                                                                                                                                                                                              |
| `announcement(stack, politeness)` | Texte de la notice annoncée si elle est encore dans la pile, sinon `''` ; préfixé `` `${NOTICE_LABEL[kind]} : ` `` à partir de la tranche 2 (T1 : texte seul, contrat actuel des régions).                                                                                                                                                                   |

Éviction : la plus ancienne notice **non `error`** part ; si toutes sont des erreurs, la tête part
(décision utilisateur 2026-11-10 : une erreur non lue n'est pas chassée par des succès).

#### 3.3 Erreurs HTTP → `{ kind, text }` (`failureNotice`)

`failureMessage(cause): string` devient une projection de `failureNotice(cause): NoticeMessage` :
le `switch` exhaustif sur `AppError.kind` rend les deux à la fois, ce qui empêche texte et type
de diverger. `PHOTO_REFUSALS` devient `ReadonlyMap<string, NoticeMessage>`. Alternative écartée :
une fonction `severityOf(AppError)` séparée — elle dupliquerait le branchement `invalid` (code
photo / `detail` / repli) et pourrait classer un texte autrement que la branche qui l'a produit.

| `AppError.kind` (cas)                                        | Texte (inchangé)                                                     | Type CA2  | Raison                                                      |
| ------------------------------------------------------------ | -------------------------------------------------------------------- | --------- | ----------------------------------------------------------- |
| `unauthenticated`                                            | Votre session a expiré. Connectez-vous pour continuer.               | `warning` | se reconnecter suffit                                       |
| `forbidden`                                                  | Cette action ne vous est pas autorisée.                              | `error`   | non résoluble seul                                          |
| `rate-limited`, délai connu                                  | Trop de requêtes. Réessayez dans N seconde(s).                       | `warning` | attendre suffit                                             |
| `rate-limited`, délai inconnu                                | Trop de requêtes. Réessayez dans quelques instants.                  | `warning` | idem                                                        |
| `invalid` + `IMAGE_TOO_LARGE`                                | La photo reçue ne correspond pas à celle envoyée.                    | `error`   | incohérence inattendue                                      |
| `invalid` + `IMAGE_REJECTED`                                 | La photo a été refusée : ce n’est pas une image JPEG ou WebP valide. | `warning` | choisir une autre image                                     |
| `invalid` + `UPLOAD_NOT_FOUND`                               | La photo envoyée n’est plus disponible. Envoyez-la à nouveau.        | `warning` | renvoyer                                                    |
| `invalid` + `UPLOAD_INCOMPLETE`                              | La photo n’a pas fini d’arriver. Réessayez dans un instant.          | `warning` | attendre                                                    |
| `invalid` + `detail` serveur (ex. 422 « Import impossible ») | `detail` du problème                                                 | `warning` | message montrable, l'utilisateur peut corriger (autre lien) |
| `invalid` sans code ni `detail`                              | La demande a été refusée par le serveur.                             | `error`   | refus inattendu                                             |
| `not-found`                                                  | La recette demandée est introuvable.                                 | `error`   | non résoluble seul                                          |
| `conflict`                                                   | La demande est en conflit avec l’état actuel. Rechargez la page.     | `warning` | recharger                                                   |
| `network`                                                    | Connexion au serveur impossible. Vérifiez votre réseau.              | `error`   | CA2 range « réseau » en erreur                              |
| `server` (dont 413, 5xx, réponse non conforme)               | Le service est indisponible. Réessayez plus tard.                    | `error`   | idem                                                        |

#### 3.4 Inventaire CA3 — message par message

Règle de répartition inchangée : les erreurs de champ et de formulaire restent en ligne
(`role="alert"`) ; seuls les résultats d'action passent par `notify`.

| #   | Texte exact                                                                                                     | Type        | Origine                                                                                   | Statut                                                                                                                                                                                                                                                                                                                  |
| --- | --------------------------------------------------------------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Votre compte a été supprimé.                                                                                    | `success`   | `features/account/ui/delete-account-section.ts` (`deleteAccount`)                         | reclassé (`info`→)                                                                                                                                                                                                                                                                                                      |
| 2   | L’appareil a été déconnecté.                                                                                    | `success`   | `features/account/ui/sessions-section.ts` (`once` → `report`)                             | reclassé                                                                                                                                                                                                                                                                                                                |
| 3   | Vos autres appareils ont été déconnectés.                                                                       | `success`   | `features/account/ui/sessions-section.ts`                                                 | reclassé                                                                                                                                                                                                                                                                                                                |
| 4   | La double authentification est activée.                                                                         | `success`   | `features/account/ui/two-factor-wizard.ts` (`confirm`)                                    | reclassé                                                                                                                                                                                                                                                                                                                |
| 5   | La double authentification est désactivée.                                                                      | `success`   | `features/account/ui/two-factor-section.ts` (`disable`)                                   | reclassé                                                                                                                                                                                                                                                                                                                |
| 6   | Votre nom a été mis à jour.                                                                                     | `success`   | `features/account/ui/profile-info-page.ts`                                                | reclassé                                                                                                                                                                                                                                                                                                                |
| 7   | Photo de profil mise à jour.                                                                                    | `success`   | `features/account/ui/avatar-section.ts` (`apply`)                                         | reclassé                                                                                                                                                                                                                                                                                                                |
| 8   | Photo de profil retirée.                                                                                        | `success`   | `features/account/ui/avatar-section.ts` (`apply`)                                         | reclassé                                                                                                                                                                                                                                                                                                                |
| 9   | La méthode de connexion a été déliée.                                                                           | `success`   | `features/account/ui/linked-accounts-section.ts`                                          | reclassé                                                                                                                                                                                                                                                                                                                |
| 10  | Votre mot de passe a été changé.                                                                                | `success`   | `features/account/ui/password-section.ts` (`changePassword`)                              | reclassé                                                                                                                                                                                                                                                                                                                |
| 11  | Votre mot de passe a été défini.                                                                                | `success`   | `features/account/ui/password-section.ts` (`setPassword`)                                 | reclassé                                                                                                                                                                                                                                                                                                                |
| 12  | Un lien de connexion a été envoyé à `${email}`.                                                                 | `info`      | `features/account/ui/reauth-panel.ts` (lien magique)                                      | inchangé                                                                                                                                                                                                                                                                                                                |
| 13  | Un lien de confirmation a été envoyé à votre adresse actuelle.                                                  | `info`      | `features/account/ui/email-section.ts`                                                    | inchangé                                                                                                                                                                                                                                                                                                                |
| 14  | `failureNotice(cause)` (tableau § 3.3)                                                                          | selon § 3.3 | `features/favorites/favorites.store.ts` `toggle` (échec d'écriture, après retour arrière) | reclassé (`error`→)                                                                                                                                                                                                                                                                                                     |
| 15  | `failureNotice(cause)`                                                                                          | selon § 3.3 | `features/favorites/favorites.store.ts` `readAccount` (lecture des favoris du compte)     | reclassé                                                                                                                                                                                                                                                                                                                |
| 16  | Vos favoris de cet appareil n’ont pas pu être ajoutés à votre compte. Ils restent enregistrés sur cet appareil. | `warning`   | `features/favorites/favorites.store.ts` (`MERGE_FAILED_MESSAGE`)                          | reclassé (`error`→) : rien n'est perdu, la fusion est retentée au prochain suivi de session (l'appareil n'est pas vidé)                                                                                                                                                                                                 |
| 17  | `failureNotice(cause)`                                                                                          | selon § 3.3 | `core/services/recipe.service.ts` `send` (création, suppression, import)                  | reclassé                                                                                                                                                                                                                                                                                                                |
| 18  | Recette « `${saved.title}` » ajoutée au catalogue.                                                              | `success`   | `core/services/recipe.service.ts` `createRecipe` (callback de succès de `send`)           | **nouveau**                                                                                                                                                                                                                                                                                                             |
| 19  | Recette supprimée.                                                                                              | `success`   | `core/services/recipe.service.ts` `deleteRecipe`                                          | **nouveau** (sans titre : `deleteRecipe(id)` ne le connaît pas, la liste « Mes recettes » ne vient pas du catalogue)                                                                                                                                                                                                    |
| 20  | Recette « `${imported.title}` » importée : N ingrédient(s), M étape(s). Vérifiez-la puis enregistrez-la.        | `success`   | `core/services/recipe.service.ts` `importRecipeFromUrl`                                   | **nouveau** ; remplace le bandeau vert en ligne d'`add-recipe-modal.ts` (non annoncé aujourd'hui) — cf. Q2                                                                                                                                                                                                              |
| 21  | Recette « `${title}` » ajoutée à Ma liste.                                                                      | `success`   | `features/favorites/ui/favorite-toggle.ts` sur `toggle → 'added'`                         | **nouveau**                                                                                                                                                                                                                                                                                                             |
| 22  | Recette « `${title}` » retirée de Ma liste.                                                                     | `success`   | `features/favorites/ui/favorite-toggle.ts` sur `toggle → 'removed'`                       | **nouveau**                                                                                                                                                                                                                                                                                                             |
| 23  | Déconnexion effectuée.                                                                                          | `info`      | `features/auth/session.store.ts` `signOut` (succès)                                       | **nouveau, sous réserve Q1** (exemple explicite de CA2)                                                                                                                                                                                                                                                                 |
| 24  | `failureNotice(cause)` ; un **401** donne la ligne 23                                                           | selon § 3.3 | `features/auth/session.store.ts` `signOut` (échec)                                        | Q1 ; remplace l'alerte en ligne « La déconnexion a échoué. Réessayez. » de `navbar.ts`. Un 401 (le serveur n'a plus de session, l'intercepteur ignore `/api/auth/*`) est traité comme une déconnexion réussie : session locale vidée, `info` « Déconnexion effectuée. » (décision de la session principale, 2026-11-10) |
| —   | Recette « `${title}` » modifiée.                                                                                | `success`   | —                                                                                         | **non implémenté** : aucune modification de recette côté front (`RecipeGateway` n'a que `getAll/getById/create/delete/importFromUrl` ; seul le serveur expose `PUT /api/recipes/:id`). Texte réservé pour la future fonctionnalité.                                                                                     |

Hors inventaire (restent en ligne, CA9) : erreurs de `add-recipe-modal` (validation Zod),
`profile-info-page`, `email-section`, `password-section`, `reauth-panel`, `avatar-section`
(`failureMessage` en ligne), `sessions-section`/`linked-accounts-section` (`failure`), pages
d'auth.

`FavoritesStore.toggle(id)` rend `Promise<FavoriteOutcome>` avec
`type FavoriteOutcome = 'added' | 'removed' | 'failed' | 'ignored'` (`ignored` : visiteur non
résolu ou écriture déjà en vol ; `failed` : l'erreur est déjà notifiée par le store). Le titre
n'existe que côté directive : c'est elle qui notifie le succès, le store garde les échecs (il en
a d'autres sans directive : lecture, fusion). Le message de succès suit l'acquittement serveur
(membre) ou l'écriture locale (visiteur) ; l'UI reste optimiste.

### 4. Réactivité

- Store : `signal<NoticeStack>` privé ; `notices = computed(() => stack().notices)` et
  `announcement(politeness)` exposés en lecture seule (`Signal<…>`, jamais `WritableSignal`).
- Minuteurs (store) : après chaque commande, `#reschedule()` annule tous les `setTimeout` et en
  arme un par notice `running` (`deadline − Date.now()`, borné à `0`) ; à l'échéance,
  `expire(stack, Date.now())`. ≤ 3 minuteurs : le réarmement complet est plus simple et sûr qu'un
  diff. La table des minuteurs est un `ReadonlyMap<number, ReturnType<typeof setTimeout>>`
  réassigné (précédent `FavoritesStore.writes`). `DestroyRef.onDestroy` les annule tous (TestBed
  détruit l'injecteur racine entre tests).
- **Ne pas** envelopper les minuteurs dans `PendingTasks` : `whenStable` attendrait 5 à 8 s.
- Horloge : `Date.now()` et `setTimeout` lus au seul bord du store ; la logique temporelle est
  pure (`now` en paramètre). Pas de `Clock` front injectée : `vi.useFakeTimers()` simule
  `setTimeout` **et** `Date` ensemble, ce qu'un port `Clock` seul ne ferait pas (il faudrait aussi
  un port d'ordonnanceur — abstraction spéculative pour un unique consommateur).
- Aucun RxJS.

### 5. État partagé & coordination

- **Store** `NotificationStore` (signals natifs) : possède la pile, partagée par 14 appels existants dans 12 fichiers non
  liés et un afficheur, commandes internes sans retour. API publique complète :

| Membre                                     | Rôle                                                                                                                                   |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `notify(message: NoticeMessage): void`     | Seul point d'entrée des émetteurs (objet unique : `notify(failureNotice(cause))` sans déstructuration). Remplace `notify(kind, text)`. |
| `dismiss(id: number): void`                | Fermeture (bouton, Échap). Remplace `dismiss()`.                                                                                       |
| `hold(id, reason)` / `release(id, reason)` | Pause/reprise, appelées par `Toast`.                                                                                                   |
| `notices: Signal<readonly Notice[]>`       | Pile affichée.                                                                                                                         |
| `announcement(politeness): Signal<string>` | Texte de chaque région vivante (deux `computed` créés une fois).                                                                       |

`current()` disparaît (seul lecteur applicatif : `LiveRegion`).

- `ToastStack`/`Toast` : signals locaux (id focalisé, origine du focus).
- Aucun gateway : pas de frontière d'I/O.

### 6. Composant de toasts

**`ToastStack`** (`app-toast-stack`)

- Hôte : `fixed inset-x-4 bottom-4 z-[60] flex flex-col gap-2 pointer-events-none sm:inset-x-auto
sm:right-6 sm:bottom-6 sm:w-96 max-h-[calc(100dvh-6rem)]` — pleine largeur moins 16 px de chaque
  côté et 16 px en dessous sur mobile, bas droite à partir de 640 px. La hauteur bornée garde la
  barre de navigation (fixe en haut, `z-40`) et le menu de profil (en haut, contexte d'empilement
  de la navbar) dégagés.
- Deux régions **persistantes**, rendues hors de tout `@if` : `<div role="status"
aria-live="polite" aria-atomic="true" class="sr-only">{{ polite() }}</div>` et `<div
role="alert" aria-live="assertive" aria-atomic="true" class="sr-only">{{ assertive() }}</div>`.
  Un seul texte par région (celui de la dernière notice ajoutée pour cette politesse) : le
  `aria-atomic="true"` existant reste juste.
- `@if (notices().length > 0)` → `<ol aria-label="Notifications" class="flex flex-col gap-2">`,
  `@for (notice of notices(); track notice.id)` → `<li class="pointer-events-auto">` +
  `<app-toast [notice]="notice" />`. Plus récent en bas (près du bord), plus ancien en haut.
- **Réparation du focus** (CA4) : `(focusin)` sur l'`<ol>` mémorise l'id du toast focalisé et,
  si `relatedTarget` vient de l'extérieur de la pile, l'**origine** du focus. Un
  `afterRenderEffect` sur `notices()` : si l'id focalisé a disparu (fermeture, Échap **ou**
  éviction), le focus va au bouton de fermeture du toast qui occupe maintenant la même position,
  sinon du précédent ; pile vide → l'origine si `isConnected`, sinon rien. `(focusout)` vers
  l'extérieur oublie l'id.

**`Toast`** (`app-toast`, `input.required<Notice>()`)

- Structure : `<app-icon [name]>` (décoratif, `aria-hidden`), `<p class="flex-1 text-sm
text-zinc-100"><span class="sr-only">{{ label }} : </span>{{ text }}</p>`, `<button
type="button" aria-label="Fermer la notification">` + `<app-icon name="x" />`. L'intitulé
  sr-only donne le type sans la couleur ; l'icône porte une **forme** distincte par type
  (coche, i, triangle, octogone) pour les voyants.
- Clavier/pointeur : `(keydown.escape)` sur l'hôte → `dismiss(id)` (le toast n'est pas dans la
  modale : la touche ne remonte pas à son gestionnaire Échap) ; `(pointerenter)`/`(pointerleave)`
  → `hold/release('pointer')` ; `(focusin)` → `hold('focus')`, `(focusout)` →
  `release('focus')` seulement si `relatedTarget` est hors de l'hôte.
- Bouton : `size-8` (32 px ≥ cible 24 px WCAG 2.5.8), icône `text-zinc-300`, survol
  `@media (hover: hover)` → `text-white`, `focus-visible:outline-2 focus-visible:outline-white`.
- Surface : `bg-zinc-900 border border-l-4 rounded-md shadow-lg px-4 py-3 flex items-start gap-3`
  - couleur d'accent du type sur bordure et icône (opaque, pas d'alpha : les ratios ci-dessous
    supposent des couleurs pleines).

**Couleurs** — calculées (script `oklch → sRGB 8 bits → luminance WCAG 2.x`, valeurs Tailwind
4.3.4 lues dans `node_modules/tailwindcss/theme.css` ; les hex obtenus recoupent la palette
publiée). Fond du toast `zinc-900` = `#18181b`, opaque : ratios indépendants du fond de page,
du voile des modales ou du mode cuisine.

| Élément                 | Token         | Hex       | Ratio sur `#18181b` | Seuil | OK  |
| ----------------------- | ------------- | --------- | ------------------- | ----- | --- |
| Texte                   | `zinc-100`    | `#f4f4f5` | 16.12:1             | 4.5   | oui |
| Icône fermer            | `zinc-300`    | `#d4d4d8` | 11.99:1             | 3     | oui |
| Anneau de focus         | `white`       | `#ffffff` | 17.72:1             | 3     | oui |
| Succès (icône, bordure) | `emerald-400` | `#00d492` | 9.14:1              | 3     | oui |
| Info                    | `sky-400`     | `#00bcff` | 8.13:1              | 3     | oui |
| Avertissement           | `amber-400`   | `#ffb900` | 10.29:1             | 3     | oui |
| Erreur                  | `red-400`     | `#ff6467` | 6.13:1              | 3     | oui |

Le bord du toast se distingue du fond de page par sa bordure colorée (≥ 6.13:1 sur le toast,
≥ 6.38:1 sur `#141414`), pas par le fond (`zinc-900` sur `#141414` = 1.04:1).

**Animation** (CA7) : `animate.enter="toast-enter"` / `animate.leave="toast-leave"` sur le `<li>`
(API native Angular 22, présente dans `@angular/core` 22.2.4). Les classes ne déclarent
`animation` que sous `@media (prefers-reduced-motion: no-preference)` dans `styles.css`
(translation de 8 px + opacité, 200 ms entrée, 150 ms sortie). Sous `reduce`, durée calculée
nulle → Angular insère/retire sans attendre.

**Empilement** : modales `fixed inset-0 z-50` (`recipe-detail-modal.ts`, `add-recipe-modal.ts`,
`cooking-mode.ts`), navbar `z-40`, menu de profil `z-50` dans le contexte de la navbar ;
toasts `z-[60]` (valeur actuelle de `LiveRegion`, conservée). Aucune modale n'utilise `inert`
ni `showModal()` (vérifié) : les toasts restent cliquables au-dessus. `pointer-events-none` sur
l'hôte, `pointer-events-auto` sur chaque `<li>` : les clics hors des toasts atteignent la
modale.

### 7. Bibliothèques

Aucune dépendance ajoutée. Icônes ajoutées au manifeste (Phosphor 2.1.1 déjà en dépendance,
fichiers vérifiés dans `@phosphor-icons/core/assets`) puis `pnpm icons:build` (la gate
`icons:check` de `pnpm check` vérifie le sprite) :

| Nom                    | Phosphor          | Graisse |
| ---------------------- | ----------------- | ------- |
| `check-circle-fill`    | `check-circle`    | `fill`  |
| `info-fill`            | `info`            | `fill`  |
| `warning-fill`         | `warning`         | `fill`  |
| `warning-octagon-fill` | `warning-octagon` | `fill`  |
| `x`                    | `x`               | `bold`  |

`toast-appearance.ts` : `{ success: { icon: 'check-circle-fill', accent: 'border-emerald-400
text-emerald-400' }, info: { 'info-fill', sky-400 }, warning: { 'warning-fill', amber-400 },
error: { 'warning-octagon-fill', red-400 } } satisfies Record<NoticeKind, { icon: IconName;
accent: string }>` — `IconName` (union générée) refuse au compilateur une icône absente du
sprite. Classes Tailwind écrites en entier (pas de concaténation) pour la détection.

### Tranches

- **Tranche 1 — la pile typée vit et expire seule** : `notice.ts`, `notice-stack.ts`, nouveau
  `NotificationStore` (pile ≤ 3, éviction, dédup avec relance, minuteurs 5/5/8 s, erreur
  persistante, pause/reprise en temps restant, ids monotones, nettoyage au destroy) ;
  `LiveRegion` lit `announcement('polite' | 'assertive')` sans préfixe ; les 14 appels passent
  à `notify({ kind, text })` **sans changer de type** ; les specs existantes lisent via
  `shownNotices`. _Fini quand_ : `notice-stack.spec.ts` et `notification-store.spec.ts` verts
  (fake timers posés avant toute notification, `advanceTimersByTimeAsync`), toutes les suites
  existantes vertes, `pnpm check:quick` vert.
- **Tranche 2 — les toasts s'affichent et se ferment** : `ToastStack` + `Toast` +
  `toast-appearance.ts`, icônes + `icons:build`, styles d'animation, remplacement de
  `LiveRegion` dans `app.html`, préfixe d'annonce (`NOTICE_LABEL`). _Fini quand_ :
  `toast-stack.spec.ts` couvre les 4 types (icône du sprite, intitulé), bouton « Fermer la
  notification », Échap sur le toast focalisé, pause au survol et au focus puis reprise, focus
  réparé après fermeture et après éviction, 2 `[aria-live]` exactement et persistants, toasts
  sans `role` vivant, axe sans violation ; `app.spec.ts` (régions) mis à jour au nouveau texte
  annoncé — changement de contrat explicite, pas d'assertion relâchée ; `pnpm check:quick` vert.
- **Tranche 3 — les échecs sont classés** : `failureNotice` + tableau § 3.3, `failureMessage`
  en projection, reclassement des lignes 1-17 de l'inventaire. _Fini quand_ : un test par
  ligne du tableau § 3.3 (`failureNotice` pur) et les specs d'intégration existantes
  (`recipe.service`, `favorites.store`, `catalog-page`, pages account) attendent les nouveaux
  types ; `pnpm check:quick` vert.
- **Tranche 4 — les actions muettes parlent** : lignes 18-22 (et 23-24 si Q1 = oui),
  `FavoriteOutcome`, retrait du bandeau d'import. _Fini quand_ : chaque nouveau message est
  vérifié par l'utilisateur dans l'application testée (`openAccountApp`/harnais catalogue :
  créer, supprimer depuis la fiche et depuis « Mes recettes », importer, ajouter/retirer un
  favori en visiteur et en membre), les tests qui attendaient « aucune notification » après un
  succès sont mis à jour explicitement ; `pnpm check` vert ; vérification navigateur à 1280 et
  375 px avec les 4 types (CA9).

### 8. Risques & retour arrière

- **Éviction d'une erreur** : écarté par décision (2026-11-10) — la plus ancienne notice non
  `error` part en premier ; seule une pile de 3 erreurs évince une erreur (la plus ancienne).
- **Annonces rapprochées** : une région ne porte qu'un texte ; deux succès dans la même seconde
  peuvent n'annoncer que le second avec certains lecteurs. Le visible garde les deux. `animate.leave`
  sous jsdom : durée calculée nulle → retrait immédiat attendu, à confirmer en RED de T2.
- **Retour arrière** : aucune migration ni état persistant ; chaque tranche est un commit
  revertable (T1 seule est rétrocompatible pour l'affichage, T2 remplace `LiveRegion`) ; rollback
  Vercel instantané.

### Décisions de l'utilisateur sur le plan (2026-11-10)

- **Q1 — Déconnexion** : oui, les deux en toast (lignes 23-24, T4) : `info` « Déconnexion
  effectuée. » au succès, `failureNotice` à l'échec ; l'alerte en ligne de la navbar disparaît.
- **Q2 — Import** : le toast remplace le bandeau vert **en gardant les comptes**. Texte de la
  ligne 20 : « Recette « `${title}` » importée : N ingrédient(s), M étape(s). Vérifiez-la puis
  enregistrez-la. » (singulier/pluriel selon le nombre ; pas de mention de vidéo).
- **Q3 — `not-found`** : reste `error` (toast persistant).
- **401 à la déconnexion** (décision de la session principale, 2026-11-10) : le serveur n'a plus de
  session ; afficher « Votre session a expiré » en laissant l'utilisateur connecté serait incohérent.
  Le 401 est traité comme une déconnexion réussie (état `anonymous`, `info` « Déconnexion
  effectuée. »). Les autres échecs (403, 429, 5xx, réseau) gardent `failureNotice` et la session.
  Sens sûr : vider la session locale n'ouvre aucun accès.
- **Éviction** : la plus ancienne notice non `error` part en premier (cf. § 3 et CA5) ; le risque
  « 3 succès chassent une erreur non lue » disparaît.

## Plan de test

### Tranche 1 — la pile typée vit et expire seule

Couche de test : unitaire pur pour `notice-stack.ts` (carve-out domaine pur), `TestBed.inject` sans
composant pour le store, `vi.useFakeTimers()` posé dans le `beforeEach`, avant toute notification,
avancé par `vi.advanceTimersByTimeAsync` (projet zoneless, aucun helper de zone). Les états de pile
sont construits par `push` successifs, jamais par littéral de `Notice` en entrée (sauf la pile vide
`{ notices: [], announced: { polite: null, assertive: null } }`, forme fixée au § 3.2) ; les
littéraux de `Notice` n'apparaissent qu'en valeur attendue.

**Property-based** : `fast-check` n'est pas une dépendance (profil `Property-based: off`), rien
ajouté. Les propriétés sont vérifiées par **énumération exhaustive bornée** : les 5 460 suites de 1 à
6 ajouts sur les 4 types (domaine fini, déterministe, sans graine). Chaque test rend la liste des
suites qui violent l'invariant, attendue vide.

#### `src/app/core/notifications/notice-stack.spec.ts` (créé, 47 tests)

| Test                                                                   | Scénario                               | Assertions clés                                                                                    |
| ---------------------------------------------------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `push` arme une notice success / info / warning (×3)                   | `push(vide, m, 7, 1000)`               | `notices` = `[{ id: 7, kind, text, timing: { mode: 'running', deadline: 6000 \| 6000 \| 9000 } }]` |
| ajoute une erreur sans aucun minuteur                                  | `push` d'une `error`                   | `notices` = `[{ id, kind: 'error', text }]` exactement (pas de `timing`)                           |
| ordre d'arrivée                                                        | 3 `push`                               | textes `A B C`, ids `1 2 3`                                                                        |
| annonce dans sa seule région (×4)                                      | `push` d'un type                       | `announcement(polite)` / `announcement(assertive)` = texte ou `''` selon `POLITENESS`              |
| dernière notice de chaque politesse                                    | success, error, warning                | polite = warning, assertive = error                                                                |
| doublon en cours                                                       | même `kind`+`text` à t=4000            | une seule notice, id 1 gardé, `deadline` 9000                                                      |
| doublon en pause                                                       | doublon d'une notice tenue par `focus` | `held`, `remaining` = 8000, raisons gardées                                                        |
| doublon d'erreur                                                       | même erreur                            | pile `toEqual` l'originale                                                                         |
| doublon non ré-annoncé                                                 | A, B, puis A                           | ids `[1, 2]`, polite reste B                                                                       |
| même texte, autre type                                                 | info puis warning même texte           | ids `[1, 2]`                                                                                       |
| éviction (×8, `it.each`)                                               | pile de 3 types variés + 4ᵉ            | ids gardés : plus ancienne non-`error` évincée ; si 3 erreurs, la tête                             |
| annonce d'une notice évincée                                           | success évincé par une 3ᵉ erreur       | polite `''`, assertive = nouvelle erreur                                                           |
| `dismiss` retire la seule visée                                        | 3 notices, `dismiss(2)`                | textes `A C`                                                                                       |
| `dismiss` de l'annoncée                                                | 2 succès, retrait du récent            | polite `''` (pas de repli sur l'ancien)                                                            |
| `dismiss` d'une non annoncée                                           | retrait de l'ancien                    | polite = récent                                                                                    |
| `dismiss` id absent                                                    | id 42                                  | pile inchangée                                                                                     |
| `hold` fige le restant                                                 | deadline 5000, hold à 2000             | `held`, `remaining` 3000, `holds {pointer}`                                                        |
| `hold` jamais négatif                                                  | hold à 9000 > deadline                 | `remaining` 0                                                                                      |
| `hold` cumule                                                          | pointer à 1000 puis focus à 5000       | `remaining` 7000, `holds {pointer, focus}`                                                         |
| `hold` erreur / id absent (×2)                                         | —                                      | pile inchangée                                                                                     |
| `release` relance                                                      | restant 3000, release à 10 000         | `running`, `deadline` 13 000                                                                       |
| `release` partiel                                                      | pointer+focus, release pointer         | `held`, `holds {focus}`, `remaining` 4000                                                          |
| `release` d'une raison non tenue                                       | tenue par focus, release pointer       | pile inchangée                                                                                     |
| `release` sur en cours / erreur (×2)                                   | —                                      | pile inchangée                                                                                     |
| `expire` aux échéances                                                 | success 5000 + warning 8000            | 4999 : les deux ; 5000 : warning ; 8000 : aucune                                                   |
| `expire` jamais une erreur                                             | `now` = `MAX_SAFE_INTEGER`             | erreur toujours là                                                                                 |
| `expire` jamais une notice en pause                                    | hold puis `now` 60 000                 | toujours là                                                                                        |
| `expire` de l'annoncée                                                 | warning + success annoncé, `now` 5000  | polite `''`                                                                                        |
| `announcement` pile vide                                               | —                                      | `''` ×2                                                                                            |
| propriété : jamais plus de 3                                           | 5 460 suites                           | aucune violation                                                                                   |
| propriété : l'ajoutée est en queue                                     | idem                                   | dernier id = id poussé                                                                             |
| propriété : une erreur n'est évincée que si la pile n'en contenait que | idem                                   | aucune violation                                                                                   |
| propriété : au plus une éviction, et seulement pile pleine             | idem                                   | évincées = 1 si pile de 3, 0 sinon                                                                 |

#### `src/app/core/notifications/notification-store.spec.ts` (réécrit, 30 tests)

| Test                                             | Scénario                                                          | Assertions clés                                                           |
| ------------------------------------------------ | ----------------------------------------------------------------- | ------------------------------------------------------------------------- |
| vide au démarrage                                | —                                                                 | `shownNotices` `[]`, deux annonces `''`                                   |
| affiche la notice notifiée (×4)                  | `notify({ kind, text })`                                          | `shownNotices` = `[{ kind, text }]`                                       |
| fermeture seule après 5000 / 5000 / 8000 ms (×3) | avance `durée − 1` puis `1`                                       | présente puis `[]`                                                        |
| erreur persistante                               | avance 1 h                                                        | toujours présente                                                         |
| échéances propres                                | success à 0, warning à 1000                                       | 5000 : warning seul ; 8999 : warning ; 9000 : `[]`                        |
| pause au survol                                  | hold à 2000, 60 s, release                                        | présente pendant la pause, 2999 ms après release présente, 3000 ms : `[]` |
| survol + focus cumulés                           | hold pointer+focus, release pointer, 60 s, release focus          | présente jusqu'à 6999 ms après le dernier release, `[]` à 7000            |
| pause d'une erreur ignorée                       | hold/release sur une erreur                                       | toujours présente après 60 s                                              |
| doublon relance le minuteur                      | doublon à 4000                                                    | même id à 8999, `[]` à 9000                                               |
| doublon en pause → durée complète                | hold à 3000, doublon à 4000, release à 10 000                     | présente 4999 ms après release, `[]` à 5000                               |
| doublon non ré-annoncé                           | A, B, A                                                           | textes `[A, B]`, polite = B                                               |
| pile de 3 (×4)                                   | 3 notices + 1                                                     | textes affichés selon la règle d'éviction                                 |
| notice évincée sans minuteur résiduel            | success évincé par 3ᵉ erreur, 60 s                                | textes `n2 n3 n4`                                                         |
| ids jamais réutilisés                            | fermeture, expiration, éviction, puis ré-émission d'un même texte | tous les ids vus distincts                                                |
| ids croissants                                   | 3 notices                                                         | ordre croissant, 3 distincts                                              |
| `dismiss` ciblé                                  | 3 notices, retrait de la 2ᵉ                                       | `n1 n3`                                                                   |
| `dismiss` id inconnu                             | —                                                                 | inchangé                                                                  |
| minuteur d'une notice fermée sans effet          | fermée puis autre notice, 5 s                                     | `['Restante.']`                                                           |
| annonces par politesse                           | success, error, warning                                           | polite = warning, assertive = error                                       |
| annonce vidée à la fermeture                     | 2 infos, ferme la récente                                         | polite `''`, `['Précédente.']`                                            |
| annonce vidée à l'expiration                     | success, 5 s                                                      | polite `''`                                                               |
| nettoyage à la destruction                       | warning puis `TestBed.resetTestingModule()`                       | minuteur armé avant (`> 0`), `vi.getTimerCount()` = 0 après               |

#### Lecture partagée `src/app/core/notifications/testing/shown-notices.ts` (créé)

`shownNotices(store) → readonly NoticeMessage[]` (`{ kind, text }` de `store.notices()`), qui remplace
les lectures de `current()`.

#### Adaptations des suites existantes

Adaptation mécanique : `recipe.service.spec.ts` (11 sites), `favorites.store.spec.ts` (13 sites),
`catalog-page.spec.ts` (1 site) — lecture `notifications.current()` repointée sur
`shownNotices(notifications)` ; la valeur attendue est inchangée, seulement mise dans la forme liste
(`{ kind, text }` → `[{ kind, text }]`, `toBeNull()` → `toEqual([])`). L'assertion est plus stricte
(elle exclut une notice de plus). Avant de repointer, j'ai vérifié qu'aucun de ces tests n'émet de
notice en plus : une sonde temporaire, qui journalisait tous les `notify` et a été retirée, a donné
148 passed / 148 sur les trois suites. `app.spec.ts` : 3 appels `notify(kind, text)` →
`notify({ kind, text })`, aucune assertion touchée (T1 garde le texte sans préfixe dans les régions).
Aucune valeur attendue n'a été modifiée.

Balayage de la sémantique d'état : seul `notification-store.spec.ts` emploie des fake timers. Aucune
autre suite n'avance l'horloge au-delà de 5 s, et aucune n'attend une région de statut vide après
une erreur (seuls `app.spec.ts` 254/255/279/293 attendent `''`, et ils partent d'une pile vide).
`LiveRegion` n'a pas de spec propre.

#### Preuve RED (2026-11-10 18:32)

- `pnpm ng cache clean` lancé avant.
- `pnpm test` (`ng test --no-watch`) : **la compilation du bundle de test échoue**, donc aucun test ne
  s'exécute. Les erreurs TS portent toutes sur des symboles applicatifs dus au GREEN : modules
  `./notice` et `./notice-stack` absents ; `NotificationStore.notices`, `announcement`, `hold`,
  `release` absents ; `notify` (2 arguments → 1 objet) ; `dismiss` (0 argument → `id`). Six fichiers
  sont concernés : les 2 nouveaux (77 tests) et les 4 adaptés (`app.spec` 65, `recipe.service` +
  `favorites.store` + `catalog-page` 148). Cela fait 290 tests non exécutables.
- Non-régression : `ng test --include` sur les 46 autres fichiers donne `Tests 860 passed (860)`.
- `pnpm typecheck` : 4 erreurs dans `tsconfig.app.json` (`testing/shown-notices.ts`, qui est inclus
  dans le projet app) et 71 dans `tsconfig.spec.json`, toutes du type ci-dessus.
  `tsconfig.server.json` est vert.
- `pnpm lint` : 215 erreurs, toutes dans les 3 fichiers créés et toutes dérivées des modules absents
  (`no-unsafe-*` 214, `restrict-plus-operands` 1 sur un opérande `any`). Elles doivent tomber dès que
  les types existent. Aucune erreur dans les suites adaptées.
- `pnpm format:check` : vert (spec reformatée par Prettier, sans changement de contenu).

Scaffold dû au GREEN : `src/app/core/notifications/notice.ts` (types et tables du § 3.1),
`notice-stack.ts` (`NoticeStack`, `push`, `dismiss`, `hold`, `release`, `expire`, `announcement`) et
la nouvelle API de `NotificationStore`. Une fois ces symboles posés, les échecs deviendront des
échecs d'assertion.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via la commande test du profil le 2026-11-10 18:32, 290 failed / 1150 total — build en échec, symboles applicatifs absents ; 860 autres verts).

### Tranche 2 — les toasts s'affichent et se ferment

Couche de test : composant `ToastStack` monté seul (`TestBed.createComponent`, store réel), requêtes
par rôle et nom, `userEvent.setup({ advanceTimers })`. Projet zoneless : `vi.useFakeTimers()` posé
dans le `beforeEach`, avant le montage ; l'horloge avance par `vi.advanceTimersByTimeAsync`, suivi de
`fixture.whenStable()`. axe s'exécute en temps réel (`vi.useRealTimers()` juste avant `axe.run`,
sinon il attend un minuteur figé). Un bouton « Action hors des toasts » est placé en tête du
`<body>` : il sert d'origine du focus et d'élément hors pile pour Échap. Placement, animation et
contraste ne sont pas observables sous jsdom : ils relèvent du Verify au navigateur.

#### `src/app/shared/ui/toasts/toast-stack.spec.ts` (créé, 33 tests)

| Test                                               | Scénario                                             | Assertions clés                                                                                                         |
| -------------------------------------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| intitulé et icône par type (×4)                    | une notice de chaque type                            | texte du toast `« <intitulé> : Recette enregistrée. »`, icônes du sprite `[<icône du type>, 'x']`, toutes `aria-hidden` |
| un bouton « Fermer la notification » par toast     | succès + erreur                                      | boutons de chaque toast = `[[CLOSE], [CLOSE]]`                                                                          |
| trois toasts au plus, le plus ancien en haut       | 4 notices non erreur                                 | `n2 n3 n4` dans l'ordre d'arrivée                                                                                       |
| une erreur reste au 4ᵉ toast                       | erreur + 2 succès + succès                           | `Erreur : n1`, `n3`, `n4`                                                                                               |
| fermeture au clic, liste retirée avec le dernier   | une erreur, clic sur Fermer                          | plus de liste `Notifications`, store vide                                                                               |
| fermeture ciblée                                   | 3 toasts, fermer le 2ᵉ                               | `n1 n3`                                                                                                                 |
| Échap sur le toast focalisé                        | focus dans le 2ᵉ, Échap                              | `n1 n3`                                                                                                                 |
| Échap hors des toasts                              | focus sur l'élément extérieur, Échap                 | les deux toasts restent                                                                                                 |
| un succès se ferme seul en 5 s                     | 4999 puis 1 ms                                       | présent, puis absent du DOM                                                                                             |
| une erreur reste                                   | 1 h                                                  | toujours affichée                                                                                                       |
| pause au survol                                    | survol à 1 s, 60 s, fin du survol                    | présent pendant le survol et 3999 ms après, absent à 4000                                                               |
| pause au focus                                     | Tab dans le toast à 1 s, 60 s, Maj+Tab dehors        | focus revenu dehors ; présent 3999 ms après, absent à 4000                                                              |
| fin du survol sans reprise si le focus reste       | focus + survol, fin du survol, 60 s, sortie du focus | présent après la fin du survol ; absent 7000 ms après la sortie du focus                                                |
| focus après fermeture : toast suivant              | 3 erreurs, clic sur Fermer du 2ᵉ                     | focus sur Fermer de `n3`                                                                                                |
| focus après fermeture du dernier : toast précédent | 2 erreurs, Échap sur `n2`                            | focus sur Fermer de `n1`                                                                                                |
| focus rendu à l'origine quand la pile se vide      | Tab depuis l'élément extérieur, Échap                | focus sur l'élément extérieur                                                                                           |
| origine disparue                                   | idem, élément extérieur retiré avant Échap           | le focus était sur Fermer ; pile vide ; focus sur `body`                                                                |
| focus après éviction du toast focalisé             | focus sur `n1`, arrivée de `n4`                      | `n2 n3 n4`, focus sur Fermer de `n2`                                                                                    |
| focus d'un toast non évincé                        | focus sur `n3`, arrivée de `n4`                      | focus inchangé                                                                                                          |
| deux régions vivantes dès le rendu                 | aucune notice                                        | `[aria-live]` = [status, alert], `polite`/`assertive`, `aria-atomic="true"`, textes `''`                                |
| annonce préfixée dans la seule région du type (×4) | une notice de chaque type                            | polite `Succès :` / `Information :` / `Avertissement :` / `''`, assertive `''` ou `Erreur : Fait.`                      |
| régions sans bouton                                | succès + erreur                                      | aucun bouton dans les régions                                                                                           |
| régions persistantes                               | erreur + succès, fermés tous les deux                | mêmes éléments (`toBe`), toujours connectés, vidés                                                                      |
| toasts hors régions vivantes                       | succès, avertissement, erreur                        | 2 `[aria-live]` exactement, aucun `aria-live`/`status`/`alert`/`log` dans la liste, la liste sans `role`                |
| axe sans violation (×3)                            | sans notice ; succès + info + avertissement ; erreur | 2 régions, nombre de toasts attendu, `violations` = `[]`                                                                |

#### Suites existantes : nouveau contrat d'annonce

À partir de T2, une région annonce `« <intitulé> : <texte> »`. Ce **changement de contrat**
explicite (§ 3.2) modifie des valeurs attendues. Ce n'est donc pas une adaptation mécanique : les
tests concernés sont rouges jusqu'au GREEN. Les types de T1 ne changent pas (le reclassement est en
T3) : les succès actuels sont encore des `info` et s'annoncent « Information : … ». Aucune assertion
n'est relâchée : chaque valeur garde l'égalité stricte et ne gagne que le préfixe.

- `notice-stack.spec.ts` (8 tests) et `notification-store.spec.ts` (2 tests) : les annonces non vides
  prennent le préfixe du type. Les annonces vides (`''`) ne changent pas.
- `app.spec.ts` : 4 textes de région préfixés (`Erreur :` ×3, `Information :` ×1). Un test ajouté
  vérifie le montage dans le shell : la notice apparaît dans la liste `Notifications`, se ferme au
  clic, et la région redevient vide.
- `security-page.spec.ts` (11 tests), `avatar-section.spec.ts` (2), `profile-info-page.spec.ts` (1),
  `my-favorites-page.spec.ts` (1) et `add-recipe-modal.spec.ts` (4, refus de photo) : textes de
  région préfixés.
- `security-page.spec.ts`, refus génériques du changement d'adresse : `queryByText(LINK_SENT)` nul
  devient `queryAllByText(LINK_SENT, { exact: false })` vide. Avec le préfixe, la requête exacte ne
  trouverait plus jamais rien, même si le lien était annoncé, et le test passerait sans rien
  vérifier. La requête par sous-chaîne couvre la région et le toast visible. L'assertion est plus
  stricte.

Méthode de balayage : une sonde jetable a été posée dans `live-region.ts`. Elle ajoutait le préfixe
aux régions, plus une liste visible avec les textes et des boutons « Fermer la notification ». La
suite complète a donné 23 échecs, tous des textes de région sans préfixe. Aucun n'était dû à un
texte en double ou à un conflit de bouton. La sonde a ensuite été annulée avec
`git checkout -- src/app/shared/ui/live-region.ts`. Les 23 tests sont ceux listés ci-dessus, hors
T1. Aucune autre suite ne lit les régions du shell.

#### Preuve RED (2026-11-10 18:56)

- `pnpm ng cache clean` lancé avant.
- `pnpm test` : le bundle ne se construit pas (`Could not resolve "./toast-stack"`). C'est le seul
  symbole manquant, dû au GREEN.
- Nature des échecs : un `toast-stack.ts` vide et jetable (`@Component({ selector:
'app-toast-stack', template: '' })`), retiré ensuite, a permis de lancer la suite complète :
  **67 failed / 1184 total**. On trouve 33 échecs dans `toast-stack.spec.ts`, 10 dans les specs de
  T1 et 24 dans les suites du shell. Ce sont tous des `AssertionError` ou des
  `TestingLibraryElementError` (élément attendu absent). Aucun délai dépassé, aucune erreur de
  harnais.
- Sans le fichier vide, `ng test --include` sur les 52 autres fichiers donne `34 failed | 1117
passed (1151)`. Les 34 échecs sont les adaptations ci-dessus. Tout le reste est vert.
- `pnpm typecheck` : 1 erreur, `TS2307 Cannot find module './toast-stack'`. `tsconfig.server.json`
  est vert.
- `pnpm lint` : 1 erreur, `no-unsafe-argument` sur `TestBed.createComponent(ToastStack)`. Elle vient
  du module absent.
- `pnpm format:check` : vert.

Scaffold dû au GREEN :

- `src/app/shared/ui/toasts/toast-stack.ts`, qui exporte `ToastStack` (`app-toast-stack`) ;
- `toast.ts`, `toast-appearance.ts` ;
- `NOTICE_LABEL` dans `notice.ts` ;
- le préfixe dans `announcement` (`notice-stack.ts`) ;
- les 5 icônes du manifeste + `pnpm icons:build` ;
- `<app-toast-stack />` à la place de `<app-live-region />` dans `app.html`.

Points de contrat pour l'implémentation :

- le texte d'un toast doit être exactement `« <intitulé> : <texte> »`, intitulé `sr-only` compris ;
- un toast n'a qu'un bouton ;
- le survol est simulé sur le bouton Fermer : les gestionnaires `pointerenter`/`pointerleave`
  posés sur l'hôte `app-toast` les reçoivent ;
- Échap est un `keydown` qui remonte depuis le bouton focalisé.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via la commande test du profil le 2026-11-10 18:56, 67 failed / 1184 total — assertions comportementales, mesurées avec un `toast-stack.ts` vide et jetable ; sans lui, le bundle échoue sur le seul module `./toast-stack`).

### Tranche 3 — les échecs sont classés

Couche de test : unitaire pur pour `failureNotice` (fonction sans Angular, entrées
`HttpErrorResponse` construites comme dans `http-problem.spec.ts`) ; les émetteurs restent testés
par leurs suites d'intégration existantes, recalibrées sur le nouveau contrat. Les succès account
(lignes 1-11 de l'inventaire) sont reclassés dans cette tranche : `### Tranches` range T3 sur
« lignes 1-17 », T4 sur 18-24.

#### `src/app/core/http/failure-message.spec.ts` (créé, 42 tests)

Deux `it.each` sur la même table de 21 cas (`CASES`) :

| Test                                   | Scénario                                                         | Assertions clés                                            |
| -------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------- |
| `failureNotice` classe … (×21)         | une cause par ligne du tableau § 3.3, plus les bornes ci-dessous | `failureNotice(cause)` `toEqual` `{ kind, text }`          |
| `failureMessage` rend le texte … (×21) | mêmes causes                                                     | `failureMessage(cause)` `toBe` `failureNotice(cause).text` |

Cas couverts : 401 `warning` ; 403 `error` ; 429 avec délai 30 s (`secondes`) et 1 s (`seconde`),
et sans délai, tous `warning` ; codes photo `IMAGE_TOO_LARGE` `error`, `IMAGE_REJECTED`,
`UPLOAD_NOT_FOUND`, `UPLOAD_INCOMPLETE` `warning` ; code photo **et** `detail` (le code
l'emporte, `error`) ; 422 avec `detail` `warning` ; 400 au code inconnu avec `detail` `warning` ;
`invalid` sans code ni détail (400 `problem`, 422 sans corps, 422 au `detail` vide) `error` ; 404
`error` ; 409 `warning` ; statut 0 `error` ; 500 et 413 `error` ; cause non HTTP (`Error`) `error`.

#### Suites existantes : nouveau contrat de type

Ce **changement de contrat** (§ 3.3, inventaire 1-17) modifie des valeurs attendues : ce n'est pas
une adaptation mécanique. Aucune assertion n'est relâchée : chaque égalité reste stricte, seul le
type (ou l'intitulé qui en dérive, et la région qui l'annonce) change.

- `features/recipes/testing/write-failures.ts` : `WriteFailure` gagne `kind: NoticeKind` (401 et
  429 `warning`, 403, 500, 503 et réseau `error`) ; `favorites/testing/favorites-http.ts` : la ligne
  404 de `FAVORITE_WRITE_FAILURES` porte `kind: 'error'`. Les suites lisent `{ kind, text: message }`
  au lieu d'un `'error'` en dur.
- `recipe.service.spec.ts` (12 tests rouges) : création, suppression et import × (401, 429 ×2)
  via `WRITE_FAILURES.kind` ; Retry-After 1 s / 2 s → `warning` ; détail 422 « Aucune recette
  trouvée sur cette page. » → `warning`. Refus génériques 400/422 et 404 restent `error`.
- `favorites.store.spec.ts` (16) : fusion échouée → `warning` (7 cas `WRITE_FAILURES` + 2 tests de
  démarrage) ; bascule ajout/retrait et lecture du compte × 429 via `kind` ; 401 sur bascule →
  `warning`.
- `security-page.spec.ts` (8), `avatar-section.spec.ts` (2), `profile-info-page.spec.ts` (1) :
  « Information : … » → « Succès : … » pour les lignes 1-11. Les lignes 12-13 (liens envoyés)
  restent « Information : ».
- `add-recipe-modal.spec.ts` (3) : les refus `IMAGE_REJECTED`, `UPLOAD_NOT_FOUND`,
  `UPLOAD_INCOMPLETE` passent en `warning`, donc de la région `alert` à la région `status` (CA6).
  L'`it.each` est scindé : `IMAGE_TOO_LARGE` reste un test `alert` = `['Erreur : …']` ; les trois
  autres assertent `statuses()` = `['Avertissement : …']` **et** `alerts()` = `[]` (`toStrictEqual`,
  rien d'assertif). Le scénario (import, photo, publication refusée) et la vérification de la
  fenêtre remplie sont factorisés sans changement (`refusePhoto`, `expectFormKept`).
- `app.spec.ts` (2) : refus 401 d'import et 429 de publication → région `status` =
  `['Avertissement : …']` et région `alert` = `['']`. Les régions sont lues dans
  `app-toast-stack` (`toastRegions`) : la fenêtre d'ajout contient aussi le `role="status"` de
  `image-picker`, qui rendrait la liste ambiguë.
- `catalog-page.spec.ts`, `my-favorites-page.spec.ts`, `my-recipes-page.spec.ts` : déjà conformes
  (500/réseau → `error`), inchangés.

Méthode de balayage : une sonde jetable (script hors dépôt) a posé `failureNotice` selon § 3.3,
l'a branchée dans `favorites.store.ts` et `recipe.service.ts`, et a reclassé en `success` les
11 appels account. Sur la suite d'origine : 44 échecs, tous listés ci-dessus. Avec les tests de
cette tranche : **1226 passed / 1226** (aucun test bloqué hors du contrat). Fichiers applicatifs
restaurés par `git checkout` ensuite.

#### Preuve RED (2026-11-10 19:30)

- `pnpm ng cache clean` lancé avant.
- `pnpm run test` : le bundle ne se construit pas — `No matching export in
"src/app/core/http/failure-message.ts" for import "failureNotice"`. Seul symbole manquant, dû au
  GREEN.
- Nature des échecs : avec un `failureNotice` jetable qui reproduit le comportement actuel
  (`{ kind: 'error', text: failureMessage(cause) }`), retiré ensuite : **54 failed / 1226 total**,
  tous des `AssertionError` (aucun délai dépassé, aucune erreur de harnais) — 10 dans
  `failure-message.spec.ts` (les lignes `warning`), 44 dans les suites adaptées. Les 11 lignes
  `error` et les 21 tests de projection passent sous ce stub parce qu'il coïncide avec le contrat
  sur ces cas ; sans stub, ils échouent avec le reste du bundle.
- `pnpm run typecheck` : 1 erreur, `TS2305 Module '"./failure-message"' has no exported member
'failureNotice'`.
- `pnpm run lint` : 3 erreurs `no-unsafe-call` / `no-unsafe-member-access` dans
  `failure-message.spec.ts`, dérivées du même symbole absent.
- `pnpm run format:check` : vert.

Scaffold dû au GREEN : `failureNotice(cause): NoticeMessage` exporté par
`src/app/core/http/failure-message.ts` (`failureMessage` en projection, `PHOTO_REFUSALS` en
`ReadonlyMap<string, NoticeMessage>`) ; `notify(failureNotice(cause))` dans `favorites.store.ts`
(`toggle`, `readAccount`) et `recipe.service.ts` (`send`) ; fusion → `warning` ; `success` aux
11 appels account (lignes 1-11).

Tous les tests de cette tranche échouent à ce stade (RED confirmé via la commande test du profil le 2026-11-10 19:30, 54 failed / 1226 total — assertions comportementales, mesurées avec un `failureNotice` jetable au comportement actuel ; sans lui, le bundle échoue sur le seul export `failureNotice`).

### Tranche 4 — les actions muettes parlent

Couche de test : les émetteurs sont testés là où le message naît — `RecipeService` (lignes 18-20),
`SessionStore` (23-24), directive `FavoriteToggle` montée dans un hôte minimal avec le vrai
`FavoritesStore` (21-22). Lecture par `shownNotices` ; dans le shell (`app.spec`,
`add-recipe-modal.spec`), lecture des régions de `app-toast-stack` et de la liste `Notifications`.
Décisions Q1 et Q2 appliquées : déconnexion en toast, alerte en ligne retirée ; import en toast avec
comptes accordés, bandeau retiré. Le message de retrait reste sans titre (ligne 19).

#### `src/app/features/favorites/ui/favorite-toggle.spec.ts` (créé, 6 tests)

| Test                                       | Scénario                              | Assertions clés                                                 |
| ------------------------------------------ | ------------------------------------- | --------------------------------------------------------------- |
| annonce l'ajout d'un visiteur              | visiteur, clic                        | `[{ success, 'Recette « Tarte Tatin » ajoutée à Ma liste.' }]`  |
| annonce le retrait d'un visiteur           | `tatin` sur l'appareil, clic          | `[{ success, 'Recette « Tarte Tatin » retirée de Ma liste.' }]` |
| ajout d'un membre annoncé après l'acquit   | membre, clic, PUT en vol puis 204     | `[]` avant la réponse, `[ADDED]` après                          |
| retrait d'un membre annoncé après l'acquit | membre avec `tatin`, clic, DELETE 204 | `[REMOVED]`                                                     |
| seul l'échec reste                         | membre, PUT 500                       | `[{ error, 'Le service est indisponible…' }]` exactement        |
| rien quand la bascule est ignorée          | session encore inconnue, clic         | `[]`, appareil intact                                           |

Les deux derniers sont des **gardes** (verts dès maintenant) : ils empêchent la directive d'annoncer
un succès sur `'failed'` ou `'ignored'`.

#### Suites existantes : nouveau contrat

Ce sont des changements de contrat (nouveaux messages, `FavoriteOutcome`, Q1), pas des adaptations
mécaniques. Aucune assertion n'est relâchée : chaque ajout est une égalité stricte, et chaque
valeur attendue modifiée est remplacée par une valeur plus précise.

- `recipe.service.spec.ts` : création, suppression et import réussis gagnent l'assertion
  `shownNotices` (lignes 18, 19, 20) ; un `it.each` neuf (×3) accorde les comptes (`2 ingrédients,
1 étape`, `1 ingrédient, 3 étapes`, `4 ingrédients, 2 étapes`), le cas `1 ingrédient, 1 étape`
  est le golden path. Les 4 tests « écriture réussie sans catalogue chargé » attendaient
  `toEqual([])` après un succès : ils attendent désormais le succès exact (prévu au `### Tranches` de
  T4). Les tests d'échec, inchangés, prouvent qu'aucun succès ne s'ajoute à un refus.
- `favorites.store.spec.ts` (19 tests) : `toggle` rend `'added'`/`'removed'` (visiteur et membre),
  `'failed'` (14 refus + session expirée), `'ignored'` (lecteur inconnu ; seconde bascule en vol :
  `['added', 'ignored']`) ; bascules croisées `['failed', 'added']`. `await toggled` devient
  `await expect(toggled).resolves.toBe(…)` : aucune autre ligne ne bouge.
- `session.store.spec.ts` : succès → `[{ info, 'Déconnexion effectuée.' }]` ; échec 500/réseau →
  `failureNotice` exact, et `error()` passe de `'sign-out-failed'` à `null` (Q1 retire cette valeur :
  `error()` ne décrit plus que la lecture de session, l'échec est porté par le toast asserté juste
  avant) ; nouvelle tentative réussie → `[échec, déconnexion]`. `markSignedOut` gagne une garde
  `[]` : une session expirée n'est pas une déconnexion demandée. Deux tests ajoutés (décision 401
  de la session principale) : 401 sur `sign-out` → `anonymous`, `viewerKey()` `'anon'`,
  `[{ info, 'Déconnexion effectuée.' }]` ; 403 → session gardée,
  `[{ error, 'Cette action ne vous est pas autorisée.' }]`.
- `session-expired.interceptor.spec.ts` (1) : le test « garde la session quand une route
  d'authentification répond 401 » passait par `session.signOut()`, dont le 401 vide désormais la
  session (décision ci-dessus). Il appelle maintenant `POST /api/auth/sign-out` directement par
  `HttpClient` : il ne juge plus que l'intercepteur (rejet 401, `viewerKey()` `'user-ana'`, aucune
  notice) ; le comportement du store est jugé dans `session.store.spec.ts`. Garde, verte.
- `navbar.spec.ts` (3) : succès → `[{ info, 'Déconnexion effectuée.' }]` ; échecs → `failureNotice`
  exact et `queryAllByRole('alert')` vide dans la navbar (un échec, une seule annonce : l'alerte en
  ligne disparaît, Q1).
- `add-recipe-modal.spec.ts` (1 test ajouté) : import réussi → région de statut et liste
  `Notifications` = `['Succès : Recette « Tarte aux poireaux de Mamie » importée : 1 ingrédient,
1 étape. Vérifiez-la puis enregistrez-la.']`, aucun texte de la fenêtre ne reprend le titre
  importé (il n'est que dans le champ Titre) : le résultat de l'import n'est annoncé qu'une fois.
- `app.spec.ts` (1) : création depuis la fenêtre d'ajout → région de statut `['Succès : Recette
« Tarte aux poireaux de Mamie » ajoutée au catalogue.']`.

Méthode de balayage : une sonde jetable a posé les 7 messages, `FavoriteOutcome`, et retiré
l'alerte de la navbar et le bandeau d'import. Suite complète avec les tests de cette tranche :
**1238 passed / 1238** (avec le 401 traité en déconnexion) — aucune autre suite ne reçoit de toast qui la casse (dont
`catalog-page`, `my-favorites-page`, `my-recipes-page`, `recipe-detail-modal`, `app-icons`, et les
déconnexions de `favorites.store`/`recipe.service`). Fichiers applicatifs restaurés un par un depuis
une copie, `git status` sans diff applicatif.

#### Preuve RED (2026-11-10 20:07)

- `pnpm ng cache clean` lancé avant.
- `pnpm run test` : **48 failed / 1238 total**, 7 fichiers. Tous des `AssertionError` (`expected []
to deeply equal [...]`, `expected undefined to be 'added'`…) et un `TestingLibraryElementError`
  (liste `Notifications` absente après l'import). Aucun délai dépassé, aucune erreur de harnais.
  Les 1190 autres sont verts.
- `pnpm run typecheck` : vert. `pnpm run lint` : vert. `pnpm run format:check` : vert.

Scaffold dû au GREEN : aucun symbole manquant. Attendu : `FavoriteOutcome` et `toggle →
Promise<FavoriteOutcome>` (`favorites.store.ts`) ; notification succès titrée dans
`favorite-toggle.ts` ; succès création/suppression/import dans `recipe.service.ts` (accord
singulier/pluriel) ; `NotificationStore` injecté dans `SessionStore`, `info` au succès,
`failureNotice` à l'échec sauf 401 (état `anonymous` + `info`), `'sign-out-failed'` retiré de `SessionError` ; alerte retirée de
`navbar.ts` ; `importSuccessMessage` et son bandeau retirés d'`add-recipe-modal.ts`.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via la commande test du profil le 2026-11-10 20:07, 48 failed / 1238 total — assertions comportementales ; typecheck, lint et format verts).

### Tranche 4bis — corrective : Correctifs de revue — RED (focus de la pile)

Origine : `## Review code`, point 1 (bloquant) et point 2 (non bloquant, retenu). Même harnais que
T2 : `wait` (`advanceTimersByTimeAsync` puis `detectChanges`), et un bouton extérieur pour
l'origine du focus. Une fermeture **à la souris** passe par `user.click`, qui envoie des
événements pointeur. Une fermeture **au clavier** passe par un focus au Tab, puis `{Enter}`,
Espace ou `{Escape}`. Un départ hors de la pile se fait par `user.click(document.body)` ou par
`blur()`. Dans les deux cas, `focusout` n'a pas de `relatedTarget`.

#### `src/app/shared/ui/toasts/toast-stack.spec.ts` (3 tests ajoutés, 1 adapté en 2 cas)

| Test                                                                                              | Scénario                                                                            | Assertions clés                                                                                                                    |
| ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| ne vole pas le focus à l'échéance d'un succès quand l'utilisateur a cliqué hors de la pile        | erreur A, succès B et C ; clic sur Fermer de B ; clic dans le vide ; 4999 puis 1 ms | focus sur `body` après le clic dans le vide ; `A, C` à 4999 ms ; `A` seul à 5000 ms (C n'est pas figé) ; focus toujours sur `body` |
| ne vole pas le focus ni ne fige un autre succès quand le focus a quitté la pile avant l'échéance  | succès n1, puis n2 1 s après ; Tab sur n1 ; `blur()` ; 4000 puis 1000 ms            | le focus était sur Fermer de n1 ; `n2` seul à l'échéance de n1 ; focus sur `body` ; pile vide à l'échéance de n2                   |
| laisse le focus au document après une fermeture à la souris, sans figer le toast voisin           | 3 succès, clic sur Fermer de n2 ; 4999 puis 1 ms                                    | focus sur `body` ; `n1, n3` à 4999 ms ; pile vide à 5000 ms                                                                        |
| passe au bouton de fermeture du toast qui prend la place du toast fermé avec Entrée / Espace (×2) | 3 erreurs ; Tab ×2 depuis l'élément extérieur, puis `{Enter}` ou Espace             | le focus était sur Fermer de n2 ; focus sur Fermer de n3                                                                           |

La fermeture par Échap qui passe le focus au voisin reste couverte par le test T2 existant
(« … toast précédent quand le dernier est fermé »). Il est inchangé.

#### Adaptation : changement de contrat, pas adaptation mécanique

Le test T2 « passe au bouton de fermeture du toast qui prend la place du toast fermé » fermait n2
par un **clic souris** et attendait le focus sur n3. Le point 2, retenu, inverse ce contrat pour la
souris : le focus n'est plus déplacé. C'est le nouveau test « … fermeture à la souris … » qui porte
ce cas. Le test d'origine passe donc à une fermeture **clavier** (Tab, puis Entrée ou Espace), et
son assertion reste la même : `document.activeElement` égal à Fermer de `n3`. Il gagne une
assertion, qui vérifie que le focus était bien sur Fermer de `n2` avant la touche. Ces deux cas
sont verts sur le code actuel. Balayage : `grep 'Fermer la notification'` sur les specs. Seul
`app.spec.ts:313` ferme un toast au clic, et il n'affirme rien sur le focus. Il n'est pas touché.

#### Preuve RED (2026-11-10 20:41)

- `pnpm ng cache clean` lancé avant.
- `pnpm run test` : **3 failed / 1242 total**, 1 fichier (`toast-stack.spec.ts`). Les trois échecs
  sont des `AssertionError` : `expected <button …> to be <body>`. Le focus est sur un bouton Fermer
  là où `body` est attendu. Aucun délai dépassé, aucune erreur de harnais. Les 1239 autres tests
  sont verts, dont les 2 cas clavier adaptés.
- `pnpm run typecheck` : vert. `pnpm run lint` : vert, sans warning. `pnpm run format:check` : vert.

Scaffold dû au GREEN : aucun. Attendu dans `toast-stack.ts`, deux points :

- un départ hors de la pile oublie le toast focalisé et l'origine. C'est le cas d'un `focusout` sans
  `relatedTarget` dont la cible est encore connectée, ou d'un élément actif absent de la pile au
  moment de la réparation ;
- la réparation n'a lieu qu'après une fermeture au clavier ou une éviction, jamais après une
  fermeture à la souris.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via la commande test du profil le 2026-11-10 20:41, 3 failed / 1242 total — assertions comportementales ; typecheck, lint et format verts).

### Tranche 5 — RED : la connexion est annoncée

Couche de test : unitaire pur pour les deux fonctions (carve-out `features/*/domain/**`) ; pages
`sign-in`, `second-factor`, `sign-up` par le harnais existant (`openAuthPage`/`startAuthPage`, vrai
routeur, `HttpAuthGateway`, `HttpTestingController`), notices lues par `shownNotices` ;
`SignInWelcome` monté **par `appConfig.providers`** (plus `provideHttpClientTesting()` et
`provideLocationMocks()`), vrai `Router` sur les vraies `routes`, vrai `SessionStore`. Projet
zoneless : temps réel, attentes par `vi.waitFor` ; `whenStable` seulement quand aucune requête n'est
en vol. Noms tirés du builder (`aSessionBody()` → « Ana Lefèvre »).

Contrats fixés par ces tests (choix `qa`, à valider par la session principale) :

- `signedInNotice` dans `features/auth/domain/signed-in-notice.ts`, `withSignInMarker` dans
  `features/auth/domain/sign-in-marker.ts`.
- `SignInWelcome` démarre **à l'initialisation de l'app déclarée dans `appConfig`**
  (`provideAppInitializer`) : les tests passent par `appConfig`, pas par le symbole. La marque est
  lue sur la **navigation du routeur** (pas sur `document.location`). Les tests du shell
  (`app.spec`) montent `App` sans `appConfig` et ne la voient donc pas.
- La reconnexion à l'espace compte (`reauth-panel`, `callbackURL: '/compte/securite'`) n'est **pas**
  une connexion : pas de marque. `security-page.spec.ts` la garde par ses égalités strictes et reste
  inchangé.

#### `src/app/features/auth/domain/signed-in-notice.spec.ts` (créé, 6 tests)

| Test                                      | Scénario                          | Assertions clés                                              |
| ----------------------------------------- | --------------------------------- | ------------------------------------------------------------ |
| souhaite la bienvenue par son nom         | `'Ana Lefèvre'`                   | `{ success, 'Connexion réussie. Bienvenue, Ana Lefèvre !' }` |
| garde le nom tel quel, sans l'interpréter | `'<b>Ana</b> & Léo'`              | texte avec le nom brut, à interpoler                         |
| souhaite la bienvenue sans nom (×4)       | `null`, `''`, `'   '`, `' \t\n '` | `{ success, 'Connexion réussie. Bienvenue !' }`              |

#### `src/app/features/auth/domain/sign-in-marker.spec.ts` (créé, 8 tests)

| Test                                              | Scénario                                                   | Assertions clés                                                                                          |
| ------------------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| marque (×6)                                       | `/`, chemin, query, fragment, query+fragment, déjà marquée | égalité exacte (`/?connexion=reussie`, `…?import=1&connexion=reussie#etape-2`…) ; déjà marquée inchangée |
| conserve la valeur décodée d'un paramètre encodé  | `/?q=tarte%20aux%20pommes%26poires`                        | `searchParams` = `[['q', 'tarte aux pommes&poires'], ['connexion', 'reussie']]`                          |
| ne double pas la marque parmi d'autres paramètres | `/compte/favoris?connexion=reussie&tri=recent`             | `getAll('connexion')` = `['reussie']`, `tri` gardé, chemin gardé                                         |

#### `src/app/features/auth/sign-in-welcome.spec.ts` (créé, 8 tests)

| Test                                                      | Scénario                                                     | Assertions clés                                                                                                                     |
| --------------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| bienvenue une fois la session lue, puis marque retirée    | `/?tri=recent&connexion=reussie`, session répondue après     | `[]` avant la réponse ; `[WELCOME]` ; `router.url` `/?tri=recent` ; un seul `go` (l'arrivée), dernier `replaceState` `/?tri=recent` |
| bienvenue sur une page protégée atteinte après la session | `/compte/favoris?connexion=reussie` (garde `requireSession`) | `router.url` `/compte/favoris` ; `[WELCOME]`                                                                                        |
| bienvenue sans nom                                        | session `name: ''`                                           | `[{ success, 'Connexion réussie. Bienvenue !' }]`                                                                                   |
| marque retirée sans bienvenue (×3)                        | session `null`, 500, panne réseau                            | `router.url` `/?tri=recent` ; `[]`                                                                                                  |
| rien au simple rechargement                               | `/?tri=recent`, session Ana                                  | `[]` ; URL inchangée ; un seul `go` ; aucun `replaceState`                                                                          |
| une seule bienvenue malgré une relecture de session       | après la bienvenue, `refresh()` répond `name: 'Ana L.'`      | `user().name` `'Ana L.'` ; toujours `[WELCOME]` (nom changé : la déduplication de la pile ne masque pas un second appel)            |

#### `src/app/features/auth/ui/sign-in-page.spec.ts` (8 tests ajoutés, 11 adaptés)

| Test                                                    | Scénario                               | Assertions clés                                              |
| ------------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------ |
| bienvenue par un seul toast en revenant à l'intention   | succès, `returnUrl=/recettes/nouvelle` | `[]` avant la relecture de session ; `[WELCOME]` à l'arrivée |
| bienvenue sans nom                                      | session `name: '  '`                   | `[{ success, 'Connexion réussie. Bienvenue !' }]`            |
| pas de bienvenue si la session relue reste vide (garde) | sign-in 200, session `null`            | alerte en ligne ; `[]`                                       |
| aucun toast après un refus (×4, gardes)                 | 401, 429, 500, réseau                  | alerte en ligne ; `[]`                                       |
| pas de bienvenue avant le second facteur (garde)        | défi `twoFactorRedirect`               | sur `/connexion/second-facteur` ; `[]`                       |

#### `src/app/features/auth/ui/second-factor-page.spec.ts` (3 tests ajoutés)

| Test                                                  | Scénario                     | Assertions clés                                   |
| ----------------------------------------------------- | ---------------------------- | ------------------------------------------------- |
| bienvenue par un seul toast en revenant à l'intention | code accepté, session Ana    | `[]` avant la relecture ; `[WELCOME]` à l'arrivée |
| pas de bienvenue si la session relue reste vide       | code accepté, session `null` | alerte ; `[]` (garde)                             |
| aucun toast sur un code refusé                        | 401 `INVALID_CODE`           | champ en erreur ; `[]` (garde)                    |

#### Suites existantes : changement de contrat, pas adaptation mécanique

Le `callbackURL` envoyé au serveur porte désormais la marque (CA10, chemin 3). Seule la valeur
attendue change, remplacée par la nouvelle valeur exacte ; aucune assertion n'est retirée ni
relâchée, la forme d'assertion reste la même (`toEqual` reste `toEqual`, `toMatchObject` reste
`toMatchObject`) et `errorCallbackURL: '/connexion'` reste attendu à l'identique, ce qui prouve
qu'il ne porte pas la marque.

- `sign-in-page.spec.ts`, 6 sites (11 tests) : renvoi de vérification (2 tests), lien magique
  (1 + 3), Google (1 + 4) : `'/recettes/nouvelle'` → `'/recettes/nouvelle?connexion=reussie'`,
  `'/'` → `'/?connexion=reussie'`.
- `sign-up-page.spec.ts`, 2 sites (4 tests) : même remplacement.

Balayage : `grep callbackURL` sur `src/**` (8 sites dans 2 suites front, tous adaptés ;
`security-page.spec.ts` = reconnexion, hors marque) et sur `server/**` (contrat serveur inchangé :
le serveur reçoit un chemin relatif, avec ou sans query). Sonde jetable posée (les deux fonctions,
notify dans les deux pages, marque dans sign-in et sign-up, `SignInWelcome` + initialiseur dans
`appConfig`) : **1275 passed / 1275**, aucune autre suite ne reçoit de toast qui la casse (dont
`app.spec`, `app.config.spec`, qui monte `appConfig`, et les parcours connectés de `account`).
Fichiers applicatifs restaurés un par un depuis une copie ; `git status` sans diff applicatif.

#### Preuve RED (2026-11-10 22:25)

- `pnpm ng cache clean` lancé avant.
- Scaffold **inerte** posé le temps de la preuve, puis retiré : `signed-in-notice.ts` rendant
  `{ kind: 'info', text: name ?? '' }`, `sign-in-marker.ts` rendant l'URL telle quelle. Sans lui,
  `pnpm run typecheck` échoue sur les deux seules erreurs `TS2307` (`./signed-in-notice`,
  `./sign-in-marker`) et le build de test aussi.
- `pnpm run test` (scaffold posé) : **37 failed / 1275 total**, 6 fichiers. Tous des
  `AssertionError` : `expected [] to deeply equal [{ kind: 'success', … }]`, `expected { kind:
'info', … } to deeply equal { kind: 'success', … }`, `expected '/?tri=recent&connexion=reussie' to
be '/?tri=recent'`, corps `callbackURL` sans la marque. Aucun délai dépassé, aucune erreur de
  harnais. Les 1238 autres sont verts, dont 11 gardes neuves.
- `pnpm run typecheck` : vert. `pnpm run lint` : vert, sans warning. `pnpm run format:check` : vert
  (scaffold posé).

Scaffold dû au GREEN : `src/app/features/auth/domain/signed-in-notice.ts` (`signedInNotice(name:
string | null): NoticeMessage`) et `src/app/features/auth/domain/sign-in-marker.ts`
(`withSignInMarker(url: AppPath): string`). Attendu ensuite : `notify(signedInNotice(user.name))`
avant `navigateByUrl` dans `sign-in-page.ts` et `second-factor-page.ts` ; `withSignInMarker` sur
les 3 `callbackURL` de `sign-in-page.ts` et celui de `sign-up-page.ts` ; `SignInWelcome` (service
racine) démarré par `provideAppInitializer` dans `app.config.ts`, qui lit la marque à la première
navigation, attend la session connue, notifie si authentifiée et retire la marque par
`navigate([], { queryParams: { connexion: null }, queryParamsHandling: 'merge', replaceUrl: true })`.

Tous les tests de cette tranche échouent à ce stade (RED confirmé via la commande test du profil le 2026-11-10 22:25, 37 failed / 1275 total — assertions comportementales, scaffold inerte posé ; typecheck, lint et format verts).

### Tranche 5bis — corrective : trous du GREEN de la tranche 5 — RED

Origine : deux trous relevés par l'implémenteur de la tranche 5, qu'aucun test ne couvrait. Ce sont
des tests de régression, nommés d'après le symptôme. Le harnais est celui de la tranche 5.

Contrat fixé : `withoutSignInMarker(url: AppPath): AppPath` dans `domain/sign-in-marker.ts` retire
la seule paire `connexion=reussie`. Il garde le texte reçu des autres paramètres (sans les
réencoder) et le fragment. Le `returnUrl` lu par les pages de connexion, de second facteur et
d'inscription en est débarrassé. Il ne reste donc ni dans la navigation finale, ni dans les liens,
ni dans la query transmise au second facteur.

#### `src/app/features/auth/sign-in-welcome.spec.ts` (1 test ajouté)

| Test                                                 | Scénario                                                                             | Assertions clés                                           |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| garde le fragment de l'adresse en retirant la marque | `/recettes/nouvelle?connexion=reussie#etape-2`, session Ana (garde `requireSession`) | `router.url` = `/recettes/nouvelle#etape-2` ; `[WELCOME]` |

#### `src/app/features/auth/ui/sign-in-page.spec.ts` (3 tests ajoutés)

Entrée : `/connexion?returnUrl=%2Fcompte%2Ffavoris%3Ftri%3Drecent%26connexion%3Dreussie%23liste`.
C'est l'adresse où la garde renvoie après un lien expiré, avec en plus un paramètre et un fragment.

| Test                                                                                                    | Scénario             | Assertions clés                                                                                     |
| ------------------------------------------------------------------------------------------------------- | -------------------- | --------------------------------------------------------------------------------------------------- |
| ne garde pas la marque dans l'adresse atteinte après la connexion, d'où un second toast au rechargement | mot de passe accepté | `router.url` = `/compte/favoris?tri=recent#liste` ; `[WELCOME]` exactement (un seul toast)          |
| ne transmet pas la marque à l'inscription                                                               | arrivée              | `href` de « Créer un compte » = `/inscription?returnUrl=%2Fcompte%2Ffavoris%3Ftri%3Drecent%23liste` |
| ne transmet pas la marque au second facteur                                                             | défi 2FA             | `router.url` = `/connexion/second-facteur?returnUrl=%2Fcompte%2Ffavoris%3Ftri%3Drecent%23liste`     |

#### `src/app/features/auth/ui/second-factor-page.spec.ts` (1 test ajouté)

| Test                                                                                                          | Scénario                                                                           | Assertions clés                                             |
| ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| ne garde pas la marque d'un retour de connexion dans l'adresse atteinte, d'où un second toast au rechargement | `returnUrl=%2Fcompte%2Ffavoris%3Fconnexion%3Dreussie%26tri%3Drecent`, code accepté | `router.url` = `/compte/favoris?tri=recent` ; un seul toast |

#### `src/app/features/auth/ui/sign-up-page.spec.ts` (1 cas ajouté à un `it.each` existant)

- « le lien « Se connecter » reprend un retour marqué, sans sa marque, validé » :
  `/inscription?returnUrl=%2Fcompte%2Ffavoris%3Fconnexion%3Dreussie` → `href` =
  `/connexion?returnUrl=%2Fcompte%2Ffavoris`. Les autres cas de la table ne changent pas.

#### `src/app/features/auth/domain/sign-in-marker.spec.ts` (9 tests ajoutés, `describe('withoutSignInMarker')`)

| Test                              | Scénario                                                                                                           | Assertions clés                                                                       |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| retire (×5)                       | seule marque, marque d'un chemin, avec fragment, au milieu d'autres paramètres, à côté d'un paramètre encodé `%20` | égalité exacte (`/`, `/recettes/nouvelle#etape-2`, `/?q=tarte%20aux%20pommes#liste`…) |
| laisse intacte (×3, gardes)       | adresse sans marque, `connexion=en-cours`, fragment `#connexion=reussie`                                           | sortie = entrée                                                                       |
| défait exactement la marque posée | `withoutSignInMarker(withSignInMarker('/recettes/nouvelle?import=1#etape-2'))`                                     | = l'original                                                                          |

Le fait que `withSignInMarker` ne double pas la marque est déjà couvert par la tranche 5. Il n'est
pas modifié.

Aucune suite existante n'est adaptée : aucune valeur attendue n'a bougé.

Sonde jetable posée : `withoutSignInMarker`, appliqué au `returnUrl` des trois pages, et
`preserveFragment: true` dans `SignInWelcome`. Résultat : **1290 passed / 1290**, aucune autre
suite cassée. Les 5 fichiers applicatifs du GREEN ont été restaurés un par un depuis une copie,
puis vérifiés par `cmp`.

#### Preuve RED (2026-11-10 22:40)

- `pnpm ng cache clean` lancé avant.
- Un scaffold **inerte** a été posé le temps de la preuve, puis retiré : `withoutSignInMarker`
  rendait l'URL telle quelle. Sans lui, `pnpm run typecheck` échoue sur une seule erreur,
  `TS2724` (`sign-in-marker.spec.ts(2,28)`, `withoutSignInMarker` non exporté), et le build de
  test échoue aussi.
- `pnpm run test` (scaffold posé) : **12 failed / 1290 total**, 5 fichiers. Tous les échecs sont
  des `AssertionError` (`Object.is equality` sur une URL qui garde `connexion=reussie`, ou sur
  `/recettes/nouvelle` sans `#etape-2`). Aucun délai dépassé, aucune erreur de harnais. Les 1278
  autres tests sont verts, dont les 3 gardes neuves.
- `pnpm run typecheck` : vert. `pnpm run lint` : vert, sans warning. `pnpm run format:check` :
  vert (scaffold posé).

Scaffold dû au GREEN : `withoutSignInMarker` exporté par `domain/sign-in-marker.ts`. Attendu :

- le `returnUrl` de `sign-in-page.ts`, `second-factor-page.ts` et `sign-up-page.ts` passe par
  `withoutSignInMarker` ;
- le retrait de la marque dans `SignInWelcome` garde le fragment (`preserveFragment: true`).

Tous les tests de cette tranche échouent à ce stade (RED confirmé via la commande test du profil le 2026-11-10 22:40, 12 failed / 1290 total — assertions comportementales, scaffold inerte posé ; typecheck, lint et format verts).

## Implémentation

### Tranche 1

- `notice.ts` : union discriminée `Notice` (variante `error` sans `timing`), tables
  `NOTICE_DURATION_MS` et `POLITENESS` en `satisfies`. `NOTICE_LABEL` sera ajouté en T2.
- `notice-stack.ts` : transitions pures. Une notice retirée (fermeture, expiration, éviction) remet
  sa région d'annonce à `null`.
- `NotificationStore` : signal privé `NoticeStack`, ids pris dans un compteur croissant,
  `Date.now()` et `setTimeout` lus dans le seul store, minuteur annulé au `DestroyRef`, hors
  `PendingTasks`. `LiveRegion` lit `announcement('polite' | 'assertive')` sans préfixe. Les
  14 appels sont passés à `notify({ kind, text })` sans changer de type.

Écarts au plan validés par l'utilisateur (2026-11-10) :

1. **Un seul minuteur**, armé sur l'échéance la plus proche et réarmé après chaque commande ou
   expiration, au lieu d'un `setTimeout` par notice dans une `ReadonlyMap` (§ 4). Comportement
   observable identique, sans table à tenir.
2. **`interface` pour les types objet** (`NoticeMessage`, `Running`, `Held`, `NoticeStack`) :
   imposé par le lint (`consistent-type-definitions`). `announced` devient
   `Readonly<Record<Politeness, number | null>>` (`consistent-indexed-object-style`). `Notice`
   reste une union `type`.
3. **`@Injectable({ providedIn: 'root' })`** conservé plutôt que `@Service()`, comme le reste du
   dépôt.

### Tranche 2

- `ToastStack` (`app-toast-stack`) remplace `LiveRegion` dans `app.html` : deux régions `sr-only`
  persistantes, `<ol aria-label="Notifications">` sous `@if`, `<li>` en `animate.enter` /
  `animate.leave`. `Toast` (`app-toast`) porte la surface sur son hôte (pas de wrapper), Échap,
  survol et focus via `host`. `TOAST_APPEARANCE` en `satisfies Record<NoticeKind, …>`,
  `NOTICE_LABEL` dans `notice.ts`, préfixe d'annonce dans `announcement()`. `live-region.ts`
  supprimé (aucune spec ni référence restante). 5 icônes ajoutées, sprite régénéré.
- Animation de sortie du dernier toast : le `@if` qui retire l'`<ol>` ne la coupe pas. Lu dans
  `@angular/core` 22.2.4 (`runLeaveAnimationsWithCallbackImpl`, `collectNestedViewAnimations`) :
  au retrait d'une vue, Angular parcourt les nœuds descendants et les vues imbriquées (`@for`) et
  attend leurs `animate.leave` avant de détacher. L'`<ol>` reste donc dans le DOM pendant les
  150 ms de sortie du dernier `<li>`. Pas d'`<ol>` masquée gardée en permanence. À confirmer au
  Verify navigateur.

Écarts au plan validés par l'utilisateur (2026-11-10) :

1. `(focusin)` posé sur chaque `<li>` (l'id vient du `@for`) ; `(focusout)` reste sur l'`<ol>`.
2. Réparation du focus gardée : un `focusout` sans `relatedTarget` (retrait du DOM) n'oublie pas
   le toast focalisé, et rien n'est fait si le focus est déjà sur un élément vivant hors pile.
3. `Toast` expose `focus()`, appelé par `ToastStack` via `viewChildren(Toast)`.
4. Translation d'animation en `0.5rem` au lieu de 8 px (règle « pas de px »).

### Tranche 3

- `failure-message.ts` : `failureNotice(cause): NoticeMessage` porte le `switch` exhaustif sur
  `AppError.kind` ; `failureMessage = (cause) => failureNotice(cause).text`. Deux constructeurs
  locaux `warning(text)` / `failure(text)` (non exportés) bâtissent les `NoticeMessage`.
  `PHOTO_REFUSALS` en `ReadonlyMap<string, NoticeMessage>` ; `problemDetail` rend un `warning`.
- `favorites.store.ts` : `notify(failureNotice(cause))` dans `toggle` ; `readAccount` reçoit
  `noticeOf: (cause) => NoticeMessage` (`failureNotice` pour la lecture, `() => MERGE_FAILED`
  pour la fusion, constante `NoticeMessage` en `warning`).
- `recipe.service.ts` : `notify(failureNotice(cause))` dans `send`.
- Lignes 1-11 : `kind: 'success'` sur les 9 appels qui les émettent (`sessions-section.report`
  couvre les lignes 2-3, `avatar-section.apply` les lignes 7-8). Lignes 12-13 inchangées (`info`).

Écarts au plan : aucun. `simplify` non lancé en agents (contrat : pas d'invocation d'agent depuis
un sous-agent) ; passe manuelle sur le diff.

### Tranche 4

- `favorites.store.ts` : `FavoriteOutcome = 'added' | 'removed' | 'failed' | 'ignored'` exporté
  (consommé par la directive) ; `toggle` rend `'ignored'` (lecteur inconnu, écriture en vol),
  `'added'`/`'removed'` après l'écriture locale (visiteur) ou l'acquittement (membre), `'failed'`
  après retour arrière et notification de l'échec.
- `favorite-toggle.ts` : notifie le `success` titré (lignes 21-22) sur `'added'`/`'removed'`
  seulement ; texte par fonction pure locale `appliedText(title, outcome)` et garde de type
  `isApplied`.
- `recipe.service.ts` : constructeurs purs locaux `createdNotice(saved)`, `DELETED_NOTICE`,
  `importedNotice(input)` et `counted(n, nom)` (pluriel au-delà de 1) ; chaque succès est notifié
  dans le callback de `send`, au moment de la réponse (lignes 18-20).
- `session.store.ts` : `NotificationStore` injecté ; `signOut` notifie `info` « Déconnexion
  effectuée. » au succès et sur 401 (`HttpErrorResponse`, état `anonymous`), sinon
  `notify(failureNotice(cause))` sans toucher à la session (lignes 23-24). `'sign-out-failed'`
  retiré de `SessionError`.
- `navbar.ts` : alerte en ligne de déconnexion retirée. `add-recipe-modal.ts` : signal
  `importSuccessMessage` et son bandeau retirés.

Écarts au plan : aucun. `simplify` non lancé en agents (sous-agent) ; passe manuelle sur le diff.
Verify navigateur de la tranche (dû : la déconnexion de la navbar et la fenêtre d'ajout sont déjà
atteignables) **non joué** par l'implémenteur, le brief interdisant de lancer un serveur ; reste à
faire par la session principale (1280 et 375 px, quatre types, CA9).

### Tranche 4bis — corrective

- `toast-stack.ts`, `forgetFocus` : un `focusout` sans `relatedTarget` dont la cible est encore
  connectée est un départ de la pile (clic dans le vide, `blur()`). Le toast focalisé et l'origine
  sont oubliés, donc aucune réparation n'a lieu à l'échéance. Un `focusout` sans `relatedTarget`
  dont la cible est détachée reste un retrait du DOM, qui ne fait rien oublier. La pause de focus
  du toast est déjà levée par `Toast.releaseFocus` dans ce cas (`relatedTarget` nul) : `toast.ts`
  n'est pas modifié.
- `toast-stack.ts`, modalité d'entrée : `(document:pointerdown)` et `(document:keydown)` posés
  dans `host` tiennent `lastInputWasPointer`, sur le modèle de l'heuristique de `:focus-visible`
  (absente de jsdom). `userEvent.keyboard` émet un `click` sans `pointerdown`, la distinction tient
  donc en test. Quand le toast focalisé disparaît après une entrée au pointeur et sans éviction
  (aucun id nouveau dans la pile), le toast et l'origine sont oubliés, sans déplacer le focus : le
  voisin ne reçoit pas le focus, et n'est donc pas mis en pause. Une fermeture au clavier ou une
  éviction répare le focus comme avant.
- **Non couvert par un test** : la condition « sans éviction ». Le cas est une éviction du toast
  focalisé alors que la dernière entrée était un pointeur (focus posé par un `pointerdown` sur
  « Fermer » relâché hors du bouton, sans `click`). Retirer la condition laisse la suite verte. Un
  test reste à ajouter par `qa` si la session principale retient le cas.
- **Non couvert par un test non plus** : la garde `isConnected` de `forgetFocus`. jsdom n'émet pas
  de `focusout` au retrait de l'élément focalisé, donc oublier sur tout `focusout` sans
  `relatedTarget` laisse aussi la suite verte. La garde protège les navigateurs qui émettent ce
  `focusout` au détachement. Elle est à confirmer au Verify navigateur (fermeture au clavier, puis
  focus sur le voisin).
- Non bloquants 3 et 4 de la revue : pas de code. Le doublon non ré-annoncé est noté en dette
  assumée dans les conséquences de l'ADR-0012. `Toast.focus()` reste une API publique à un seul
  site d'appel (`ToastStack`, via `viewChildren(Toast)`), écart validé au T2 : la pile ne peut pas
  atteindre le bouton d'un toast autrement sans lire son DOM.

Écarts au plan : aucun. `simplify` non lancé en agents (sous-agent) ; passe manuelle sur le diff.
Verify navigateur non joué par l'implémenteur (brief : aucun serveur) ; le parcours de la revue
(`## Verify` › Revue de PR) reste à rejouer par la session principale.

### Tranche 5 — toast à la connexion

- `domain/signed-in-notice.ts` : `signedInNotice(name)` rend un `success`. Le nom est rogné ; vide
  ou fait de blancs, il vaut l'absence de nom. Il est interpolé dans le texte, jamais en HTML.
- `domain/sign-in-marker.ts` : `SIGN_IN_MARKER` (`connexion=reussie`), `hasSignInMarker(url)` et
  `withSignInMarker(url)`. La marque est ajoutée au texte de l'URL, avant le fragment, sans
  réécrire la query : l'encodage des autres paramètres reste celui reçu (`%20` ne devient pas `+`).
  Une URL déjà marquée est rendue telle quelle.
- `sign-in-page.ts` et `second-factor-page.ts` : après `session.refresh()`, si `session.user()`
  n'est pas nul, `notify(signedInNotice(user.name))` puis `navigateByUrl(returnUrl)`.
- `withSignInMarker` sur les 3 `callbackURL` de `sign-in-page.ts` et celui de `sign-up-page.ts`.
  `errorCallbackURL` et la reconnexion (`reauth-panel`) ne sont pas touchés.
- `sign-in-welcome.ts` : service racine. `start()` s'abonne au premier `NavigationEnd`
  (`take(1)`, `takeUntilDestroyed`), regarde la marque dans `urlAfterRedirects`, attend
  `session.whenKnown()`, notifie si la session est authentifiée, puis retire la marque par
  `navigate([], { queryParams: { connexion: null }, queryParamsHandling: 'merge', replaceUrl: true })`.
  `app.config.ts` l'appelle dans `provideAppInitializer`, sans attente : le démarrage n'est jamais
  bloqué.
- **Vérification Better Auth 1.7.18** (`node_modules/better-auth`) : un `callbackURL` relatif avec
  query est accepté et redirigé en entier. Détails :
  - `api/middlewares/origin-check.mjs`, `originCheckMiddleware` et `originCheck` : la validation
    passe par `isTrustedOrigin(url, { allowRelativePaths: true })`.
  - `auth/trusted-origins.mjs`, `matchesOriginPattern` → `isSafeRelativeURL` : une URL qui commence
    par `/` est acceptée sans consulter `trustedOrigins`, si elle n'est ni `//`, ni `\`, ni porteuse
    d'un caractère de contrôle, et si son chemin (avant `?`/`#`) n'a pas de `%2F`/`%5C`. La query
    n'est pas contrôlée.
  - Redirections : lien magique (`plugins/magic-link/index.mjs`, `magicLinkVerify` :
    `new URL(callbackURL, baseURL)`), vérification d'e-mail (`api/routes/email-verification.mjs`,
    `verifyEmail` : `ctx.redirect(ctx.query.callbackURL)`), Google (`api/routes/callback.mjs` :
    `c.redirect(callbackURL)` depuis l'état OAuth). Aucune ne tronque la query.
  - Transport : le `callbackURL` est encodé dans le lien envoyé (`encodeURIComponent` dans
    `sign-up.mjs`, `sign-in.mjs` et `email-verification.mjs` ; `searchParams.set` dans le lien
    magique).
  - Échec de vérification : `appendQueryParams` ajoute `error=…` à la query existante. Le retour
    porte donc la marque avec une session anonyme ; elle est retirée sans toast.

Écarts au plan : aucun. `simplify` non lancé en agents (sous-agent) ; passe manuelle sur le diff.

Points à trancher, non couverts par un test :

1. **Fragment perdu au retrait de la marque.** `navigate([], …)` sans `preserveFragment: true`
   retire le fragment de l'URL. Exemple : `/recettes/nouvelle?connexion=reussie#etape-2` devient
   `/recettes/nouvelle`. L'appel est celui du plan, laissé tel quel.
2. **Marque restée dans un `returnUrl`.** Cas d'un retour marqué vers une page protégée avec une
   session anonyme (lien expiré). La garde redirige vers `/connexion?returnUrl=…connexion%3Dreussie`.
   La marque n'est plus dans la query de premier niveau, elle n'est donc pas retirée. Une connexion
   par mot de passe affiche le toast, puis navigue vers l'URL marquée. Un rechargement de cette
   page afficherait un second toast.

Verify navigateur non joué par l'implémenteur (brief : aucun serveur). Il est dû à cette tranche,
car la connexion par mot de passe est déjà atteignable : chemin 1 et retrait de la marque, à jouer
par la session principale.

### Tranche 5bis — corrective

- `domain/sign-in-marker.ts` : `withoutSignInMarker(url): AppPath` découpe l'URL au premier `#`,
  puis la query au premier `?`. Elle retire les seules paires `connexion=reussie`, au texte exact,
  et laisse les autres paires telles que reçues, sans les réencoder. S'il ne reste aucune paire,
  le `?` disparaît. Le fragment est gardé et n'est jamais lu : `#connexion=reussie` reste intact.
  Le résultat repasse par `safeReturnUrl` au lieu d'un cast. C'est l'identité ici, puisque seul le
  texte après `?` change. `splitFragment` (local) est partagé avec `withSignInMarker`.
- `sign-in-page.ts`, `second-factor-page.ts`, `sign-up-page.ts` : le `returnUrl` lu dans la query
  passe par `withoutSignInMarker(safeReturnUrl(…))`. Il en sort sans marque, ce qui vaut pour la
  navigation finale, les liens croisés et la query du second facteur. Les `callbackURL` remettent la
  marque par `withSignInMarker`.
- `sign-in-welcome.ts` : `preserveFragment: true` au retrait de la marque.

Écarts au plan : aucun. Les deux points laissés à trancher en tranche 5 (fragment perdu, marque
restée dans un `returnUrl`) sont clos par cette tranche. `simplify` non lancé en agents
(sous-agent) ; passe manuelle sur le diff.

## Journal des tranches

- **Tranche 1 — la pile typée vit et expire seule** : GREEN 1150 / 1150 · refactor : un
  commentaire retiré (il décrivait le minuteur sans en donner la raison), reste du diff relu sans
  autre changement · serveur rapide 940 passed / 240 skipped.
- **Tranche 2 — les toasts s'affichent et se ferment** : GREEN 1184 / 1184 · refactor : lecture de
  `viewChildren(Toast)` sortie du suivi de l'effet de réparation du focus (lue seulement au moment
  de déplacer le focus), reste du diff relu sans autre changement · serveur rapide 940 passed /
  240 skipped.
- **Tranche 3 — les échecs sont classés** : GREEN 1226 / 1226 · refactor : `problemDetail`
  réécrit en garde précoce (une seule sortie conditionnelle), reste du diff relu sans autre
  changement · serveur rapide 940 passed / 240 skipped.
- **Tranche 4 — les actions muettes parlent** : GREEN 1238 / 1238 · refactor : constructeurs de
  notices de `recipe.service.ts` renommés (`createdNotice`, `DELETED_NOTICE`, `importedNotice`),
  reste du diff relu sans autre changement · serveur rapide 940 passed / 240 skipped.
- **Tranche 4bis — corrective : focus de la pile** : GREEN 1242 / 1242 · refactor : aucun (diff
  de `toast-stack.ts` relu, rien à simplifier ; deux conditions vues non couvertes par mutation
  manuelle, tracées sous `## Implémentation`) · serveur rapide 940 passed / 240 skipped.
- **Tranche 5 — la connexion est annoncée** : GREEN 1275 passed / 1275 total · refactor :
  détection de la marque unifiée dans `hasSignInMarker` (domaine pur, appelée par
  `withSignInMarker` et `SignInWelcome`, à la place d'un second lecteur basé sur `router.parseUrl`)
  · serveur rapide 940 passed / 240 skipped.
- **Tranche 5bis — corrective** : GREEN 1290 passed / 1290 total · refactor : découpe au fragment sortie en `splitFragment`, partagée par `withSignInMarker` et
  `withoutSignInMarker` · serveur rapide 940 passed / 240 skipped.

## Verify

Tranches 1 et 2 — **jouées au navigateur** le 2026-11-10 (session principale), front seul
`ng serve --port 4201` (API absente : 502 attendus en console, seules erreurs relevées), notices
injectées par le store depuis la console de développement (`ng.getComponent`).

- **1280 × 800** : pile en bas à droite, marges 24 px, largeur 384 px, `z-index: 60`,
  `pointer-events: none` sur le conteneur (clics autour non bloqués). Quatre types rendus
  (icône, bordure colorée, texte, bouton « Fermer »).
- **800 × 600** et **375 × 812** : pleine largeur avec marges sur mobile, aucun défilement
  horizontal, texte sur deux lignes lisible.
- **Éviction** : avec succès + avertissement + erreur affichés, une info ajoutée évince le succès ;
  l'erreur reste (décision « erreurs en dernier »).
- **Régions** : exactement deux `[aria-live]` — `status`/`polite` « Information : Un lien de
  connexion a été envoyé à ana@example.com. », `alert`/`assertive` « Erreur : Le service est
  indisponible. Réessayez plus tard. ».
- **Sortie du dernier toast** : après `dismiss`, le `<li>` reste dans le DOM avec `toast-leave` et
  une animation active, puis disparaît : le `@if` ne coupe pas l'animation.
- **Non vérifié** : la fluidité des animations (panneau du navigateur masqué, animations
  ralenties) et le rendu sous `prefers-reduced-motion: reduce` (règle CSS vérifiée sous
  `@media (prefers-reduced-motion: no-preference)` seulement). Contrastes : ratios calculés au
  plan, pas mesurés au navigateur.

Résultat : **PASS** sous ces réserves.

### Revue de PR (2026-11-10, `code-reviewer`)

Front seul, `ng serve --port 4201 --proxy-config proxy.conf.json` (API absente). Le processus a été
arrêté avec tout son groupe, et `ss -ltnp` montre ensuite le port 4201 libre.

- **Steps** : ouvrir `/` à 800 × 600. Injecter par le store (`ng.getComponent`) une erreur A, puis
  deux succès B et C. Cliquer à la souris sur « Fermer » de B. Cliquer sur une zone vide de la page,
  puis attendre 6 s.
- **Observé** : la pile s'affiche (bordures et icônes par type, bas droite). Au clic sur « Fermer »,
  le focus passe au bouton de C, et C est mis en pause (`held`). Au clic dans le vide, le focus va à
  `body` et C repart. **Quand C expire, le focus est déplacé sur « Fermer » de l'erreur A** alors
  que l'utilisateur avait quitté la pile (cf. `## Review code`, point 1).
- **Capture d'écran** : pile erreur + succès à 800 × 600, rendu conforme. Fichier local hors dépôt :
  `~/.claude/projects/-home-j-ned-Projects-RecetteFamily-app-recette/d0b0200d-106f-4e0d-b479-0d8e711513dd/tool-results/mcp-Claude_Browser-blob-1794339361092-m6t90h.jpg`.
- **Console** : seulement les 502 attendus (API absente). Aucune erreur JS.
- **Non joué** : les parcours réels de T3 et T4 (déconnexion, import, création, suppression,
  favori membre). Ils demandent une session et l'API : la création redirige vers `/connexion`.
  Ils sont couverts par les suites d'intégration.

Résultat : **FAIL** sur le focus après expiration. Le rendu et la console sont conformes.

### Re-revue de PR (2026-11-10, `code-reviewer`, `d558039`)

Front seul sur le port 4201, API absente. Le processus a été arrêté avec tout son groupe, et
`ss -ltnp` montre ensuite le port 4201 libre. Les événements sont réels (clavier et souris du
panneau Chromium).

- **Fermeture au clavier** : trois erreurs n1, n2, n3. Focus sur « Fermer » de n2, puis Entrée. Le
  focus arrive sur « Fermer » de n3. La garde `isConnected` ne casse pas la réparation au
  détachement.
- **Scénario du point 1** : erreur A, succès B et C. Clic souris sur « Fermer » de B : le focus
  reste sur le bouton qui sort, puis passe à `body`, et C reste `running`. Clic dans le vide, puis
  attente de 6 s : C a expiré et le focus est toujours sur `body`.
- **Capture d'écran** : pile A, B, C à 800 × 600. Fichier local hors dépôt :
  `~/.claude/projects/-home-j-ned-Projects-RecetteFamily-app-recette/d0b0200d-106f-4e0d-b479-0d8e711513dd/tool-results/mcp-Claude_Browser-blob-1794341864100-78xz4p.jpg`.
- **Console** : seulement les 502 attendus (API absente). Aucune erreur JS.

Résultat : **PASS**. Restent à jouer avec l'API : les parcours de T3 et T4, et le rendu sous
`prefers-reduced-motion: reduce`.

### Correctifs de revue (tranche 4bis) — joués au navigateur (session principale, 2026-11-10)

Front seul sur 4201, événements réels (clavier et souris du panneau) :

- **Fermeture au clavier** : trois erreurs n1, n2, n3 ; focus sur « Fermer » de n2, Entrée → n2
  retiré du store, le `<li>` passe par `toast-leave`, le focus est sur « Fermer » de n3 (la garde
  `isConnected` de `forgetFocus` ne casse pas la réparation au détachement).
- **Scénario du reviewer** : erreur A, succès B et C ; clic souris sur « Fermer » de B, puis clic
  dans le vide → focus sur `body` ; 6 s plus tard, la pile ne contient plus que A (C a expiré, pas
  figé), le focus est toujours sur `body`.

Résultat : **PASS**. Restent à jouer avec l'API et une session (hors portée locale sans base) :
déconnexion (dont 401), import / création / suppression, favoris en membre ;
`prefers-reduced-motion: reduce`.

### Tranche 5 — jouée au navigateur (session principale, 2026-11-10)

Front seul sur 4201, API absente (session non authentifiée) :
`/?tri=recent&connexion=reussie#liste` → URL `/?tri=recent#liste` (marque retirée, `tri` et
fragment gardés), aucun toast. Le chemin authentifié (toast « Connexion réussie… ») n'est
pas jouable sans API : couvert par `sign-in-welcome.spec.ts`, `sign-in-page.spec.ts` et
`second-factor-page.spec.ts`, à confirmer en production.

### Tranche 5 — revue de PR (2026-11-10, `code-reviewer`)

Front seul sur le port 4201, API absente. Le processus a été arrêté avec tout son groupe, et
`ss -ltnp` montre ensuite le port 4201 libre.

- **Steps** :
  - `/?tri=recent&connexion=reussie#liste` donne l'URL `/?tri=recent#liste`. La marque est retirée
    en `replaceUrl`, `tri` et le fragment sont gardés, aucun toast, et la région polie reste vide
    (session anonyme).
  - `/connexion?returnUrl=%2Fcompte%2Ffavoris%3Ftri%3Drecent%26connexion%3Dreussie%23liste` : le
    lien « Créer un compte » vaut `/inscription?returnUrl=%2Fcompte%2Ffavoris%3Ftri%3Drecent%23liste`,
    sans la marque.
  - « Continuer avec Google » envoie `POST /api/auth/sign-in/social`, qui répond 502 (API absente).
- **Capture d'écran** : page de connexion. Fichier local hors dépôt :
  `~/.claude/projects/-home-j-ned-Projects-RecetteFamily-app-recette/d0b0200d-106f-4e0d-b479-0d8e711513dd/tool-results/mcp-Claude_Browser-blob-1794348716622-fm83wg.jpg`.
- **Console** : seulement les 502 attendus. Aucune erreur JS.

Résultat : **PASS**. Le chemin authentifié (le toast lui-même) reste à confirmer en preview ou en
production. Les tests le couvrent.

## Review code

Diff jugé : `git diff b253087..HEAD` (tranches 5 et 5bis, commits `91e1fff` et `c952407`).

**Verdict** : APPROVED
**Gates CI locaux** : tests ✅ / lint ✅ / build ✅. Toutes les gates ont tourné après `pnpm ng cache clean` : `pnpm run icons:check` 0, `format:check` 0, `typecheck` 0, `lint` 0, `test` 0 (58 fichiers, 1290/1290), `test:server:quick` 0 (38 fichiers, 940 passed et 240 skipped), `build` 0
**Checks mécaniques** : 3 hit(s) — altitude presenter (advisory). `sign-in-page.ts` (269 LOC) et `second-factor-page.ts` passent à 6 dépendances avec `NotificationStore`. `aak-spec-lint.sh` : 1 violation documentaire (T5-6).
**Warnings de gate** : aucun. La sortie entière de chaque gate a été lue.
**Rendu compilé** : N/A (aucun composant `shared/ui` touché ; pages d'auth existantes)
**Preuve de verify runtime** : ✅ (cf. `## Verify` › Tranche 5 et « Tranche 5 — revue de PR » : PASS, console propre hors 502 attendus)
**Score de mutation** : N/A (profil sans outil : la commande de mutation reste « à câbler »)
**Conventions Angular 20+** : ✅
**Cross-platform** : ✅
**Tests** : ✅
**Sécurité** : ✅
**Alignement spec** : ✅

**Points examinés** :

- **Aucun toast sans session authentifiée.**
  - `SignInWelcome` attend `session.whenKnown()` et ne notifie que si `session.user()` n'est pas
    nul.
  - Les chemins 1 et 2 testent aussi `user()` après `refresh()`.
  - Tests : session anonyme, lecture 500 et réseau donnent tous `[]`, avec la marque retirée.
  - La marque ne porte aucun texte : le nom vient de la session et il est interpolé.
  - Seul effet possible d'un lien forgé `?connexion=reussie` : un utilisateur **déjà connecté**
    voit « Connexion réussie. Bienvenue, {son nom} ! ». C'est cosmétique, sans texte maîtrisé par
    un tiers.
- **Pas de redirection externe.**
  - `withSignInMarker` ne modifie que la query d'un `AppPath`, déjà validé par `safeReturnUrl`
    (préfixe `/`, ni `//`, ni `\`, ni caractère de contrôle). Le chemin reste inchangé.
  - `withoutSignInMarker` repasse par `safeReturnUrl`.
  - `SignInWelcome` ne navigue que par `navigate([])` : il reste sur l'URL courante et ne retire que
    le paramètre.
  - Conclusion de l'implémenteur **vérifiée** dans Better Auth 1.7.18 :
    - `originCheckMiddleware` valide `callbackURL` et `errorCallbackURL` par
      `isTrustedOrigin(url, { allowRelativePaths: true })` ;
    - `matchesOriginPattern` → `isSafeRelativeURL` refuse `//`, `\`, les caractères de contrôle et
      `%2F`/`%5C` dans le chemin, puis contrôle que l'origine résolue est inchangée ;
    - `disableOriginCheck: false` dans `server/auth/auth.ts`.

    La validation est donc tenue deux fois, au front et au serveur.
- **`SignInWelcome`** :
  - `provideAppInitializer` appelle un `start()` synchrone : le démarrage n'est pas bloqué.
  - L'abonnement se fait avant la navigation initiale ; il porte `take(1)` sur le premier
    `NavigationEnd`, puis `takeUntilDestroyed(DestroyRef racine)`.
  - Pas de fuite : l'abonnement se termine après le premier `NavigationEnd`, ou à la destruction
    de l'app.
  - Un seul toast, même quand la session est relue ensuite (test dédié).
- **Les trois `returnUrl`** (`sign-in-page`, `second-factor-page`, `sign-up-page`) passent par
  `withoutSignInMarker(safeReturnUrl(…))`. Les 4 `callbackURL` reposent la marque.
  `ERROR_CALLBACK_URL` vaut `/connexion`, sans marque ; les tests l'épinglent (`errorCallbackURL`
  = `'/connexion'` ×4).
- **Tests** :
  - Les `callbackURL` attendus gagnent `?connexion=reussie` avec une égalité stricte inchangée.
    C'est le changement de contrat de CA10, chemin 3 : rien n'est relâché.
  - Les oracles sont justes : texte exact, `[]` sur chaque échec, URL finale sans marque, et
    `replaceState` sur le retrait.
  - Les deux trous du GREEN T5 (fragment perdu, marque restée dans un `returnUrl`) sont fermés par
    des tests de régression en 5bis.
  - `defait exactement la marque posée` épingle l'aller-retour.

**Tests notables** :

- ⚠️ `sign-in-page.spec.ts` et `second-factor-page.spec.ts` : le titre « … d'où un second toast au
  rechargement » se lit à l'envers. Le test prouve l'absence du second toast ; « sinon » serait
  juste. Dans `sign-in-page.spec.ts`, le bloc « quand l'intention initiale porte encore la
  marque » contient aussi les tests d'échec, qui partent de `/connexion` sans marque.
- ✨ `sign-in-welcome.spec.ts` : il démarre la vraie `appConfig`, épingle `go` et `replaceState`,
  et couvre les cas anonyme, 500, réseau, sans nom, page protégée, fragment et relecture.

**Altitude composant** (advisory, non bloquant) :

- ⚠️ `src/app/features/auth/ui/sign-in-page.ts` : 269 LOC et 6 dépendances (seuil franchi par
  `NotificationStore`). Candidat : sortir « connexion réussie → toast + navigation » dans une
  facade d'auth, partagée avec `second-factor-page.ts`, qui duplique la même séquence
  `refresh → user → notify → navigateByUrl`.

**Risque résiduel** (advisory, § 8) :

- réversibilité : `continu`, sans état persistant · monitoring : Vercel Observability (à mettre en
  place)
- Non couvert par les gates : le chemin 3 avec une vraie redirection Better Auth (lien magique,
  Google, vérification d'e-mail). À confirmer en preview Vercel avant ou juste après la fusion.

**Non bloquants** :

- **T5-1.** `src/app/features/auth/require-anonymous.guard.ts:11` est un **quatrième lecteur** de
  `returnUrl`, et il ne passe pas par `withoutSignInMarker`. Prenons un utilisateur connecté qui
  ouvre directement `/connexion?returnUrl=%2Fx%3Fconnexion%3Dreussie`, par exemple un onglet
  laissé sur la page de connexion après s'être connecté ailleurs. Il est redirigé vers
  `/x?connexion=reussie` à la première navigation : toast de bienvenue, puis marque retirée. Le
  cas est vrai sur le fond et sans risque, mais c'est incohérent avec les trois autres lecteurs.
  Piste : `withoutSignInMarker(safeReturnUrl(…))` aussi dans la garde.
- **T5-2.** `sign-in-marker.ts:8-11` et `:29-35` : `hasSignInMarker` décode la query
  (`URLSearchParams`), alors que `withoutSignInMarker` ne retire que la paire au texte exact. Une
  variante encodée (`connexion=%72eussie`) est donc détectée mais pas retirée d'un `returnUrl`.
  Elle est inoffensive, puisque `SignInWelcome` ne lit que la première navigation.
- **T5-3.** Vérification d'e-mail en échec : Better Auth ajoute `error=…` au `callbackURL` marqué
  (pas d'`errorCallbackURL` sur ce chemin). Si, par extraordinaire, une session est ouverte dans
  le navigateur, le toast « Connexion réussie » s'affiche à côté d'une erreur. C'est improbable
  (compte non vérifié, donc pas connecté) ; je le trace sans rien demander.
- **T5-4.** `reauth-panel.ts:78` : la reconnexion par lien magique n'est pas marquée. C'est un choix
  du plan, cohérent : ce n'est pas une connexion nouvelle.
- **T5-5.** Lignes de statut de l'en-tête : voir l'altitude ci-dessus.
- **T5-6.** `aak-spec-lint.sh` : « Tranche 5bis — corrective : refactor non statué ». Le
  refactor est bien tracé au Journal, mais sous un titre différent de celui d'`## Implémentation`
  (« … : trous du GREEN de la tranche 5 »). C'est documentaire : il suffit d'aligner les deux
  titres.

---

**Revue de la tranche 4bis (historique)**

Diff jugé (re-revue) : `git diff 975c937..d558039`, soit `toast-stack.ts`, `toast-stack.spec.ts`,
l'ADR-0012 et la spec. La revue initiale portait sur `a972bd8...975c937` ; elle est conservée
plus bas, sous « Revue initiale ».

**Suite donnée (session principale, 2026-11-10)** : R1 corrigé — phrase « Origine : … » recollée
d'un seul tenant, bloc navigateur 4bis déplacé sous `## Verify`, `aak-spec-lint.sh` vert
(33 assertions). Le reviewer ayant jugé le code approuvable une fois R1 réparé, plus rien ne
bloque. R2 à R4 et le test « réparation sans éviction après pointeur » restent en dette non
bloquante.

**Verdict** : REJECTED
**Gates CI locaux** : tests ✅ / lint ✅ / build ✅. Toutes les gates ont tourné après `pnpm ng cache clean` : `pnpm run icons:check` 0, `format:check` 0, `typecheck` 0, `lint` 0, `test` 0 (55 fichiers, 1242/1242), `test:server:quick` 0 (38 fichiers, 940 passed et 240 skipped), `build` 0
**Checks mécaniques** : `aak-spec-lint.sh` signale 1 violation sur la spec (point R1). Le code n'a pas changé de nature depuis la revue initiale (12 hits advisory, hors diff).
**Warnings de gate** : aucun. La sortie entière de chaque gate a été lue.
**Rendu compilé** : ✅ (composants `shared/ui` à sélecteur élément)
**Preuve de verify runtime** : ✅ (cf. `## Verify` › Re-revue de PR : PASS, console propre hors 502 attendus)
**Score de mutation** : N/A (profil sans outil : la commande de mutation reste « à câbler »)
**Conventions Angular 20+** : ✅
**Cross-platform** : ✅
**Tests** : ✅
**Sécurité** : ✅
**Alignement spec** : ❌ (point R1, documentaire)

**Re-revue — jugement du correctif** :

- **Point 1 (bloquant) : corrigé.** `forgetFocus` oublie maintenant le toast et l'origine quand un
  `focusout` sans `relatedTarget` a une cible encore connectée. Le test « … quand le focus a quitté
  la pile avant l'échéance » (`blur()` après Tab) couvre ce cas **indépendamment** de l'heuristique
  pointeur : sans le correctif, le focus irait sur n2. Le correctif est confirmé au navigateur.
- **Non bloquant 2 : corrigé.** Une fermeture à la souris ne répare plus le focus, donc le voisin
  n'est plus figé. Le test qui fermait au clic est passé au clavier (Entrée et Espace). Son
  assertion est inchangée et il en gagne une. C'est un changement de contrat tracé, pas un
  relâchement.
- **Non bloquants 3 et 4** : documentés (ADR-0012 › Conséquences ; `## Implémentation`).
- **Les deux conditions non couvertes, signalées par l'implémenteur, ne bloquent pas.**
  - **Garde `isConnected`** : jsdom ne la teste pas, mais Chromium la confirme (fermeture au
    clavier, puis focus sur le voisin, joué deux fois : par la session principale et par la revue).
  - **Condition « sans éviction » après une entrée pointeur** : si on la retirait, un utilisateur
    souris dont le toast focalisé est évincé verrait son focus tomber sur `body` au lieu du voisin.
    Ce serait une dégradation mineure, pas un vol de focus. Un test reste souhaitable :
    `pointerdown` sur « Fermer », relâché hors du bouton, puis éviction par un 4ᵉ toast, et le
    focus doit être sur le voisin.

**Points à corriger (re-revue)** :

- **R1. Bloquant, documentaire.** `specs/009-toasts-types.md:886-903` — un collage a corrompu la
  spec. Le bloc Verify de la session principale (« Correctifs de revue (tranche 4bis) — joués au
  navigateur ») a été inséré **au milieu** de la ligne « Origine : `## Review code`, point 1… » du
  Plan de test de la tranche 4bis. Trois conséquences :
  - la ligne 903 devient un faux titre `## Review code` : la spec a deux sections de ce nom ;
  - la preuve navigateur de la session principale n'est pas sous `## Verify` ;
  - `aak-spec-lint.sh` échoue : « preuve RED absente ou incomplète » pour la tranche 4bis, dont le
    texte est coupé.

  **Correction attendue** :
  - recoller la phrase « Origine : `## Review code`, point 1 (bloquant) et point 2 (non bloquant,
    retenu). Même harnais que T2… » d'un seul tenant ;
  - déplacer le bloc « Correctifs de revue (tranche 4bis) — joués au navigateur » sous `## Verify` ;
  - relancer `aak-spec-lint.sh` jusqu'au vert.

  Aucun code n'est à changer. Une fois R1 corrigé, la branche est approuvable en l'état.

**Non bloquants (re-revue)** :

- **R2.** `toast-stack.ts:20-21` : `(document:pointerdown)` et `(document:keydown)` sont des
  écouteurs Angular. En zoneless, chaque frappe ou clic n'importe où dans l'application marque la
  vue et planifie un cycle de détection. Le coût est faible (OnPush, signals), mais il est
  permanent. Piste : `addEventListener` natif dans le constructeur, retiré au `DestroyRef`, puisque
  le drapeau n'est pas un état de vue.
- **R3.** `toast-stack.ts:67-71` : certaines technologies d'assistance synthétisent un `pointerdown`
  lors d'une activation au curseur virtuel. Dans ce cas, le focus tombe sur `body` au lieu du
  voisin. À observer avec NVDA ou VoiceOver le jour où un test lecteur d'écran sera joué.
- **R4.** `toast-stack.ts:67` : `evicted` vaut vrai dès qu'un id **nouveau** apparaît dans le même
  rendu, même si le toast perdu a été fermé et non évincé. C'est un cas limite rare (fermeture à la
  souris et nouvelle notice dans le même rendu).

**Revue initiale (`a972bd8...975c937`, historique)** : verdict REJECTED, point 1 bloquant
(corrigé en `d558039`). Les lignes de statut ci-dessous datent de cette revue.

**Alignement spec (revue initiale)** : ❌ (CA4 : point 1)

**Contrôles demandés** :

- **Inventaire CA3** : 20 appels `notify` hors spec, tous conformes au § 3.4, lignes 1 à 24. Aucune
  action d'écriture ne reste muette. Les échecs d'envoi de photo restent dans `image-picker`, et
  ceux des pages d'auth et des facades account restent en ligne (CA9). La ligne « modifiée » est
  absente, ce qui est justifié : il n'existe pas de modification de recette côté front.
- **CA2** : le classement de `failureNotice` suit le § 3.3 ligne à ligne, avec un `switch`
  exhaustif. La fusion de favoris échouée est en `warning`, la déconnexion en `info`.
- **401 à la déconnexion** : le sens est sûr, puisque seule la session locale est vidée.
  L'intercepteur ignore `/api/auth/*`, donc rien n'est fait en double. La décision est épinglée par
  `session.store.spec.ts` (401 et 403).
- **Minuteurs** : un seul `setTimeout`, hors `PendingTasks`, annulé au `DestroyRef`
  (`vi.getTimerCount()` vaut 0 après destruction). Les ids sont monotones.
- **Abonnements** : aucun `subscribe` ajouté. Les signals sont exposés en lecture seule.
- **Éviction** : `evictionVictim` retire la plus ancienne notice non `error`, à défaut la tête.
  C'est couvert par l'énumération bornée et par le navigateur.
- **Régions vivantes** : exactement deux, persistantes, sans bouton. Les toasts ne portent aucun
  `role` vivant.
- **Échap** : le gestionnaire est sur l'hôte du toast. Les modales écoutent sur leur propre élément,
  donc la touche ne les ferme pas.
- **Contraste** : les ratios sont calculés au plan et cohérents avec le rendu.
- **`prefers-reduced-motion`** : l'animation n'est déclarée que sous `no-preference`.
- **Angular 22** : signals, `host`, `animate.enter` et `animate.leave`, `afterRenderEffect`.
  `OnPush` est le défaut du projet.
- **Tests** : aucune assertion relâchée dans les suites adaptées. Les `toEqual([])` après un succès
  sont remplacés par la valeur exacte. `queryAllByText(…, { exact: false })` est plus strict que
  l'ancienne requête. Le harnais `wait` (`detectChanges` après l'avance des timers) est justifié :
  `whenStable` attendrait un rendu planifié sous des timers simulés.

**Tests notables** :

- ⚠️ `toast-stack.spec.ts`, bloc « focus après la disparition d'un toast » : aucun cas ne couvre un
  focus parti vers `body` (clic dans le vide) suivi d'une expiration. C'est le trou par lequel le
  point 1 est passé.
- ✨ `notice-stack.spec.ts` : les propriétés sont vérifiées sur 5 460 suites énumérées, sans graine
  et de façon déterministe, avec un oracle d'éviction exact.
- ✨ `add-recipe-modal.spec.ts`, import réussi : le test vérifie que l'annonce n'a lieu qu'une fois.
  Le titre n'est que dans le champ, il n'est pas repris dans la fenêtre.

**Risque résiduel** (advisory, § 8) :

- réversibilité : `continu` (aucune migration, aucun état persistant) · monitoring : Vercel
  Observability (à mettre en place)
- Non couvert par les gates : les parcours T3 et T4 dans une application réelle, avec l'API et une
  session : déconnexion, y compris le 401 ; import, création et suppression depuis la fiche et
  depuis « Mes recettes » ; favori membre. Ils sont dus au « Fini quand » de T4 et doivent être
  joués avant la fusion.
- Non couvert par les gates : le rendu sous `prefers-reduced-motion: reduce` n'a pas été observé.

**Points à corriger** (si REJECTED) :

1. **Bloquant.** `src/app/shared/ui/toasts/toast-stack.ts:85-91` (`forgetFocus`) et `:93-100`
   (`focusIsElsewhere`) — **le focus est volé après une expiration**. Un `focusout` sans
   `relatedTarget` n'oublie jamais `focusedId`. Or c'est ce qui arrive quand l'utilisateur quitte
   la pile en cliquant dans le vide : le focus va à `body`. De plus, `focusIsElsewhere` traite
   `body` comme « pas ailleurs ». À l'expiration du toast mémorisé, l'effet de réparation déplace
   donc le focus sur un autre toast, ou sur l'origine, plusieurs secondes après que l'utilisateur
   est parti. Si ce toast est un succès, il se retrouve en pause indéfinie par `hold('focus')`.
   - **Reproduit au navigateur** : on clique « Fermer » à la souris, puis dans le vide ; 5 s plus
     tard, le focus est sur « Fermer » de l'erreur restante.
   - **Contraire à CA4** : le focus est déplacé alors que l'utilisateur n'a rien fermé.
   - **Correction attendue** : oublier `focusedId` (et l'origine) quand le `focusout` n'a pas de
     `relatedTarget` et que sa cible est **encore connectée** : c'est un départ de la pile, pas un
     retrait du DOM. Ou, au moment de la réparation, n'agir que si l'élément actif était dans la
     pile au dernier rendu.
   - **Test de régression nommé d'après le symptôme**, dans `toast-stack.spec.ts` : focus sur un
     succès, `blur` vers `body` (ou clic hors pile), échéance atteinte, puis
     `document.activeElement` doit valoir `body`. Variante : aucun succès restant n'est mis en
     pause.

**Non bloquants** (à trancher par la session principale, aucun ne conditionne l'APPROVED) :

2. `toast-stack.ts:58-75` : quand on ferme un toast **à la souris**, le focus passe au toast suivant
   (Chromium focalise le bouton cliqué). Ce toast est alors en pause jusqu'au prochain clic
   ailleurs. C'est cohérent avec CA4 pour le clavier, mais pour la souris un succès cesse
   d'expirer. Piste : ne réparer le focus que si `:focus-visible` était actif sur le bouton fermé.
3. `notice-stack.ts:67-71` : un doublon n'est pas ré-annoncé. C'est la décision du § 3.1. En
   revanche, un utilisateur de lecteur d'écran qui réessaie une action et retombe sur la même
   erreur n'entend rien de neuf, et l'erreur est déjà affichée. À noter dans l'ADR-0012
   (conséquences), ou bien ré-annoncer en vidant la région puis en la remplissant au tick suivant.
4. `toast.ts:38-42` : `focus()` est une API publique à un seul site d'appel (`ToastStack`).
   L'écart a été validé par l'utilisateur au T2 ; il est tracé ici pour mémoire.

**Correctifs appliqués** (Tranche 4bis, 2026-11-10, `angular-expert`, non commités) :

1. **Point 1, bloquant, corrigé.** `toast-stack.ts`, `forgetFocus` : un `focusout` sans
   `relatedTarget` dont la cible est encore connectée oublie le toast focalisé et l'origine. La
   pause de focus du toast est levée par `Toast.releaseFocus`, déjà en place. Couvert par les tests
   « ne vole pas le focus à l'échéance d'un succès quand l'utilisateur a cliqué hors de la pile »
   et « ne vole pas le focus ni ne fige un autre succès quand le focus a quitté la pile avant
   l'échéance ».
2. **Point 2, non bloquant, retenu et corrigé.** `toast-stack.ts` : la modalité d'entrée
   (`(document:pointerdown)` / `(document:keydown)` dans `host`) empêche la réparation après une
   fermeture à la souris ; le voisin ne reçoit pas le focus et n'est pas mis en pause. Couvert par
   « laisse le focus au document après une fermeture à la souris, sans figer le toast voisin » et
   par les deux cas clavier adaptés (Entrée, Espace).
3. **Point 3, non bloquant, documenté.** Doublon non ré-annoncé : dette assumée dans les
   conséquences de l'ADR-0012. Pas de code.
4. **Point 4, non bloquant, documenté.** `Toast.focus()` public : tracé sous `## Implémentation` ›
   Tranche 4bis. Pas de code.

## Complément — tranche 5 : toast à la connexion (2026-11-10)

### Constat de l'utilisateur

En production, la déconnexion affiche bien son toast, mais **la connexion n'en affiche aucun**.
L'inventaire CA3 ne la listait pas.

### Critère d'acceptation

- **CA10 — Connexion annoncée** : toute connexion réussie affiche un toast `success`
  « Connexion réussie. Bienvenue, {nom} ! », ou « Connexion réussie. Bienvenue ! » si la
  session n'a pas de nom. C'est valable pour tous les chemins :
  1. mot de passe (`sign-in-page`, après `session.refresh()` authentifiée) ;
  2. second facteur (`second-factor-page`, après validation du code) ;
  3. lien magique, Google et lien de vérification d'e-mail après inscription
     (`autoSignInAfterVerification`) : retour par redirection du serveur, donc rechargement
     complet de la page.

  Un seul toast par connexion, et aucun toast :
  - sur un échec ;
  - sur un simple rechargement d'une session déjà ouverte ;
  - quand la session se révèle anonyme au retour (lien expiré).

### Plan technique (session principale)

- **Texte** : fonction pure `signedInNotice(name: string | null): NoticeMessage` dans
  `features/auth/domain/`. Un nom vide ou composé seulement d'espaces vaut l'absence de nom.
- **Chemins 1 et 2 (dans l'app)** : `notify(signedInNotice(user.name))` juste avant
  `navigateByUrl(returnUrl)`.
- **Chemin 3 (redirection)** :
  - Le `callbackURL` envoyé au serveur (lien magique, Google, inscription, renvoi de
    vérification) porte la marque `connexion=reussie`. Fonction pure
    `withSignInMarker(url: AppPath): string`, qui conserve les paramètres et le fragment
    existants.
  - `errorCallbackURL` ne porte **pas** la marque.
  - Au démarrage, un service racine (`SignInWelcome`, lancé depuis l'initialisation de l'app)
    lit la marque dans l'URL courante. Il attend que la session sorte de l'état inconnu, puis :
    - session authentifiée → `notify(signedInNotice(nom))` ;
    - dans tous les cas → retrait de la marque par
      `router.navigate([], { queryParams: { connexion: null }, queryParamsHandling: 'merge', replaceUrl: true })`.
  - La marque ne déclenche rien d'autre qu'un toast, et seulement si la session est
    authentifiée. Le nom est interpolé, jamais injecté en HTML.
- **Hors périmètre** : la session restaurée au simple chargement de l'app, sans marque.

### Tranche 5

Fonctions pures, chemins 1 et 2, marque et `SignInWelcome` (chemin 3). Critère de fin :
CA10 couvert par les tests, gates vertes, vérification au navigateur du chemin 1 et du retrait
de la marque.
