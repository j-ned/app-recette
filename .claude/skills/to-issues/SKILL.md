---
name: to-issues
description: >-
  Découpe un besoin fonctionnel clarifié (ou un PRD) en unités de travail
  actionnables, formulées fonctionnellement. Dernier maillon discovery de la
  chaîne AAK (`grill-me` → `to-prd` → `to-issues` → cycle de dev) : à utiliser
  après `/grill-me` ou `/to-prd`. Le découpage reste sur le QUOI ; il ne prescrit
  aucune implémentation technique, laissée à l'agent / au repo qui exécutera
  l'issue (le cycle `architect` → `qa` → `angular-expert` → `code-reviewer`).
  Invocable par `/to-issues`.
---

# `/to-issues` — découper un besoin en issues actionnables

Tu découpes un besoin fonctionnel **déjà compris** (issu de `/grill-me` ou
formalisé par `/to-prd`) en une liste d'issues actionnables. Tu ne re-discutes pas
le besoin ici.

## Pré-requis

Si le besoin n'est pas clair, ne génère pas d'issues : c'est prématuré. Renvoie
vers `/grill-me`. Un découpage prématuré produit des tickets qu'il faudra refaire.

## Règle d'or : des issues fonctionnelles, pas techniques

Chaque issue décrit une **tranche de valeur du point de vue utilisateur**, pas une
tâche d'implémentation.

- ✅ « Permettre à l'utilisateur de réinitialiser son mot de passe »
- ❌ « Créer le composant ResetPasswordForm » / « Ajouter une route API /reset »

Le COMMENT (composants, archi, API, stack) est volontairement laissé ouvert :
c'est l'agent ou le contexte du repo qui exécutera l'issue qui décidera, en lisant
le `CLAUDE.md` et les conventions de *ce* repo. Tes issues doivent rester
réutilisables quel que soit le projet.

## Principes de découpage

- **Verticalité.** Chaque issue apporte de la valeur observable de bout en bout,
  pas une couche technique isolée.
- **Indépendance.** Autant que possible, une issue se livre seule. Quand il y a une
  dépendance d'ordre, indique-la explicitement.
- **Granularité.** Assez petite pour être traitée d'un bloc, assez grande pour
  porter de la valeur. Si une issue contient « et » plusieurs fois, elle est
  probablement à scinder.
- **Priorisation.** Reprends les priorités du besoin (Must / Should / Could) et
  propose un ordre de traitement logique.

## Format de chaque issue

```
### [Titre court orienté valeur]

**Besoin** : En tant que [utilisateur], je peux [action] afin de [bénéfice].

**Critères d'acceptation** (observables, sans détail technique) :
- [ ] …
- [ ] …

**Hors scope** : ce que cette issue ne couvre PAS (si pertinent).

**Dépendances** : autres issues qui doivent précéder (si pertinent).

**Priorité** : Must / Should / Could
```

## Sortie

Par défaut, produis la liste en **markdown brut**, prête à être copiée ou
versionnée.

Si l'utilisateur veut créer les issues directement sur GitHub, tu peux les créer
via l'outil GitHub disponible dans la session (MCP GitHub, ou la CLI `gh` si le
repo en dispose) — mais demande confirmation avant, et n'en crées aucune sans
accord explicite.

## Posture

- Une issue = une intention claire. Si tu n'arrives pas à formuler la valeur
  utilisateur d'une issue, c'est qu'elle est technique : remonte d'un cran.
- Termine par une vue d'ensemble : la liste ordonnée des issues et le chemin
  logique de livraison, prête à entrer dans le cycle de dev.
