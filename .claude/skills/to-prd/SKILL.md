---
name: to-prd
description: >-
  Transforme un besoin fonctionnel déjà clarifié en Product Requirements Document
  (PRD) structuré. Maillon de la chaîne discovery AAK (`grill-me` → `to-prd` →
  `to-issues` → cycle de dev) : à utiliser après que le besoin a été compris et
  validé (typiquement après `/grill-me`). Reste sur le QUOI et le POURQUOI ;
  n'introduit aucun choix technique, aucune maquette, aucun découpage en tâches.
  Invocable par `/to-prd`.
---

# `/to-prd` — formaliser un besoin en PRD

Tu transformes un besoin fonctionnel **déjà clarifié et validé** en un PRD propre.
Tu ne re-découvres pas le besoin ici (c'est le rôle de `/grill-me`) — tu le
formalises.

## Pré-requis

Le besoin doit être clair. S'il reste des zones d'ombre majeures (problème flou,
utilisateur indéfini, succès non mesurable), ne produis pas un PRD à trous :
signale ce qui manque et propose de repasser par `/grill-me` avant.

## Règle d'or : un PRD reste agnostique sur l'implémentation

Un PRD décrit le QUOI et le POURQUOI, jamais le COMMENT. Il laisse délibérément la
conception ouverte pour ne pas brider les équipes en aval (ici, le cycle
`architect` → `qa` → `angular-expert` → `code-reviewer`).

Interdits dans le PRD :
- choix techniques (stack, archi, modèle de données, API)
- maquettes, descriptions d'écrans, détails d'UI
- découpage en tâches ou en tickets
- estimations d'effort

Si une exigence ne peut s'exprimer qu'en termes de solution, c'est qu'elle n'est
pas encore un vrai *requirement* : reformule-la en termes de besoin utilisateur
observable.

## Structure du PRD

Produis un document markdown avec les sections suivantes. Adapte la profondeur à
la taille du besoin — pas de remplissage.

### 1. Contexte & problème
Le problème qu'on résout, en quelques phrases. Pour qui, et pourquoi maintenant.
Le coût de ne rien faire.

### 2. Objectifs
Ce qu'on cherche à accomplir, exprimé en résultats (outcomes), pas en
fonctionnalités. 2 à 4 objectifs maximum, priorisés.

### 3. Utilisateurs cibles
Le ou les types d'utilisateurs concernés, avec leur contexte et ce qui les motive.
Préciser le segment prioritaire si plusieurs.

### 4. Exigences fonctionnelles
Le cœur du document. Liste des capacités attendues, formulées du point de vue de
l'utilisateur :
> « En tant que [utilisateur], je peux [action] afin de [bénéfice]. »

Pour chaque exigence, ajoute des **critères d'acceptation** observables (sans
détail technique) : à quoi on reconnaît que l'exigence est satisfaite. Indique la
priorité (Must / Should / Could).

### 5. Cas limites & comportements attendus
Du point de vue utilisateur : que se passe-t-il quand les choses partent mal,
quels états d'erreur, quels cas tordus. Pas de gestion technique des erreurs —
juste l'expérience attendue.

### 6. Hors scope
Ce qui est explicitement exclu de cette itération. Section essentielle : elle
protège le périmètre.

### 7. Critères de succès
Comment on mesure que le besoin est satisfait une fois livré. Signaux observables,
idéalement quantifiables.

### 8. Hypothèses & contraintes
Ce qu'on tient pour acquis ; les contraintes métier, légales, temporelles
connues. Les questions encore ouvertes, le cas échéant.

## Posture

- Concis et précis. Un bon PRD se lit vite et ne laisse pas de place à
  l'interprétation.
- Formulation orientée utilisateur partout, même dans les critères d'acceptation.
- Si tu dois faire une hypothèse pour combler un trou mineur, marque-la
  explicitement comme telle plutôt que de la présenter comme un fait.

À la fin, propose à l'utilisateur de relire/ajuster, puis suggère `/to-issues`
pour découper le PRD validé en unités de travail.
