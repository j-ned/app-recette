# ADR-0012 — Notifications typées : règle de classement, pile dans le store, annonce séparée de l'affichage

- Statut : proposé (spec 009)
- Date : 2026-11-10

## Context

`NotificationStore` ne garde qu'un message `info | error`, remplacé par le suivant, sans fermeture
ni expiration ; `LiveRegion` l'affiche dans deux régions vivantes persistantes (`status`,
`alert`). La spec 009 exige quatre types classés par une règle commune (CA2), une pile de trois
toasts au plus avec déduplication (CA5), des durées par type avec pause au survol et au focus
(CA4), une annonce polie ou assertive par des régions présentes dès le chargement (CA6). Le
projet est zoneless (pas de `fakeAsync`) ; une requête en vol bloque `whenStable`. Chaque
nouvelle fonctionnalité émettra des résultats d'action : le classement et le contrat du store
s'imposent à tout le code à venir.

## Decision

1. **Règle de classement unique** (CA2) : `success` (action faite), `info` (fait neutre),
   `warning` (non fait, résoluble en attendant ou en agissant), `error` (non résoluble seul).
   Les échecs HTTP sont classés **au même endroit que leur texte** : `failureNotice(cause)`
   rend `{ kind, text }` depuis le `switch` exhaustif sur `AppError.kind` ;
   `failureMessage` n'en est qu'une projection. Les erreurs de champ et de formulaire restent en
   ligne (`role="alert"`) et ne passent jamais par le store.
2. **La pile et ses minuteurs vivent dans le store**, pas dans le composant : transitions pures
   (`notice-stack.ts`, `now` en paramètre) ; le store lit `Date.now()` et arme `setTimeout` à son
   seul bord, en projection de l'état (`deadline` des toasts en cours). Une erreur n'a pas de
   minuteur **par construction** (variante d'union sans `timing`).
3. **Annonce séparée de l'affichage** : deux régions vivantes `sr-only` persistantes portent
   chacune le texte de la dernière notice ajoutée de sa politesse ; la pile visible n'est pas une
   région vivante. La fermeture d'une notice vide sa région sans retomber sur une plus ancienne.
4. **Pas de `Clock` front injectée** : les fake timers du runner simulent `setTimeout` et `Date`
   ensemble ; la logique temporelle est pure.

## Consequences

- Tout nouvel émetteur appelle `notify({ kind, text })` ou `notify(failureNotice(cause))` ; un
  type mal choisi se lit dans une revue contre la règle, pas dans un composant.
- Une notice survit à la destruction du composant qui l'a émise (navigation, fermeture de
  modale) : le minuteur ne dépend d'aucun cycle de vie de vue.
- Tests : transitions en unitaire pur ; store et composant sous `vi.useFakeTimers()` posé avant
  la première notification, `advanceTimersByTimeAsync`. Les minuteurs ne sont pas des
  `PendingTasks` (sinon `whenStable` attendrait leur échéance).
- Lecteurs d'écran : le texte est lu une fois à l'arrivée, sans le bouton de fermeture ; en
  navigation au curseur, il existe deux fois (région masquée + toast visible).
- Deux annonces polies dans la même seconde peuvent n'en faire entendre qu'une.
- **Dette assumée** : un doublon n'est pas ré-annoncé. Un utilisateur de lecteur d'écran qui
  réessaie une action et retombe sur la même erreur n'entend rien de neuf, alors que l'erreur est
  déjà affichée dans la pile. La ré-annonce (vider la région, puis la remplir au tick suivant) n'est
  pas retenue pour l'instant : elle demande un second rendu par notification.

## Alternatives considered

- **Toasts rendus dans les régions vivantes** (chaque toast enfant de `status` ou `alert`) :
  ordre visuel scindé entre deux conteneurs (ou `display: contents`, fragile pour
  l'accessibilité), bouton « Fermer la notification » lu à chaque arrivée, `aria-atomic`
  à abandonner. Écarté.
- **Minuteurs dans le composant** : la durée de vie d'une notice dépendrait du montage de la vue,
  et la déduplication (relance du minuteur) traverserait store et composant. Écarté.
- **`severityOf(AppError)` séparée du texte** : duplique le branchement `invalid` (code photo,
  `detail`, repli) et laisse texte et type diverger. Écarté.
- **Port `Clock` + port d'ordonnanceur côté front** : deux abstractions pour un seul
  consommateur, sans gain de testabilité sur les fake timers. Écarté.
